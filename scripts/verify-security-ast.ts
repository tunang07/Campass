import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

/**
 * CamPass v5.1 — AST Security & Anti-Vibecode Gate (`pnpm verify:security-ast`)
 *
 * Sử dụng TypeScript Compiler API kiểm tra tĩnh 100% mã nguồn `src/`:
 * 1. [P0-1 Guard] Trong mọi tệp `'use server'`:
 *    - Cấm xuất khẩu bất kỳ biến/hàm nào không phải `export async function ...Action(...)`.
 *    - Cấm tên hàm chứa `ForUser`, `ForIdentity`, `ForBuyer`, `InDatabase`.
 *    - Cấm nhận tham số điều khiển danh tính / DB từ Client (`userId`, `actorUserId`, `sellerId`,
 *      `buyerId`, `reporterId`, `reviewerId`, `identity`, `overrideIdentity`, `db`, `database`).
 *    - Thân hàm `export async function` bắt buộc chỉ được ủy quyền trực tiếp qua Action Gateway
 *      (`executeAuthenticatedAction`, `executePreOnboardingAction`, `executePublicRateLimitedAction`,
 *      hoặc hàm con tạo từ `createAuthenticatedAction` / `createPreOnboardingAction` / `createPublicRateLimitedAction`).
 * 2. [Zero Placebo Env Guard]:
 *    - Đối chiếu `.env.example` khớp 1-1 với `serverEnvSchema` trong `src/lib/env.ts` (trừ `NODE_ENV`).
 *    - Mọi biến môi trường khai báo trong `.env.example` bắt buộc phải được đọc thật trong mã nguồn
 *      nghiệp vụ/hạ tầng bên ngoài `src/lib/env.ts` và `src/app/api/health/route.ts` (hoặc CI/scripts).
 * 3. [Zero `any` & Zero `@ts-ignore` Guard]:
 *    - Cấm tuyệt đối `any` tường minh và `@ts-ignore` / `@ts-nocheck` trong toàn bộ `src/`.
 */

const ALLOWED_GATEWAY_EXEC_NAMES = new Set([
  'executeAuthenticatedAction',
  'executePreOnboardingAction',
  'executePublicRateLimitedAction',
]);

const ALLOWED_GATEWAY_FACTORY_NAMES = new Set([
  'createAuthenticatedAction',
  'createPreOnboardingAction',
  'createPublicRateLimitedAction',
]);

const FORBIDDEN_ACTION_NAME_REGEX =
  /(ForUser|ForIdentity|ForBuyer|InDatabase|InTx)$/i;

const FORBIDDEN_CLIENT_PARAM_NAMES = new Set([
  'userId',
  'actorUserId',
  'sellerId',
  'buyerId',
  'reporterId',
  'reviewerId',
  'identity',
  'overrideIdentity',
  'db',
  'database',
]);

export interface SecurityAstViolation {
  rule:
    | 'USE_SERVER_EXPORT_NOT_ASYNC_ACTION'
    | 'USE_SERVER_REEXPORT_FORBIDDEN'
    | 'USE_SERVER_INLINE_DIRECTIVE_FORBIDDEN'
    | 'USE_SERVER_FORBIDDEN_HELPER_NAME'
    | 'USE_SERVER_FORBIDDEN_PARAM_NAME'
    | 'USE_SERVER_BYPASSES_GATEWAY'
    | 'ENV_SCHEMA_DRIFT'
    | 'PLACEBO_ENV_VAR'
    | 'FORBIDDEN_ANY_OR_TS_IGNORE';
  file: string;
  line: number;
  detail: string;
}

function walkFiles(dir: string, exts: ReadonlySet<string>): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, exts));
    } else if (exts.has(path.extname(entry.name))) {
      results.push(full);
    }
  }
  return results;
}

function isUseServerDirectiveStatement(stmt: ts.Node): boolean {
  if (!ts.isExpressionStatement(stmt)) {
    return false;
  }
  return (
    (ts.isStringLiteral(stmt.expression) ||
      ts.isNoSubstitutionTemplateLiteral(stmt.expression)) &&
    stmt.expression.text === 'use server'
  );
}

function hasUseServerDirective(sf: ts.SourceFile): boolean {
  const firstStmt = sf.statements[0];
  return Boolean(firstStmt && isUseServerDirectiveStatement(firstStmt));
}

function hasExportModifier(node: ts.Node): boolean {
  if (!ts.canHaveModifiers(node)) return false;
  const mods = ts.getModifiers(node);
  return Boolean(mods?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));
}

function hasAsyncModifier(node: ts.Node): boolean {
  if (!ts.canHaveModifiers(node)) return false;
  const mods = ts.getModifiers(node);
  return Boolean(mods?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword));
}

function getLineNumber(sf: ts.SourceFile, pos: number): number {
  return sf.getLineAndCharacterOfPosition(pos).line + 1;
}

function collectObjectPropertyNamesInTypeOrInitializer(
  node: ts.Node,
  out: Set<string>
): void {
  if (ts.isPropertySignature(node) || ts.isPropertyAssignment(node)) {
    if (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) {
      out.add(node.name.text);
    }
  }
  ts.forEachChild(node, (child) =>
    collectObjectPropertyNamesInTypeOrInitializer(child, out)
  );
}

export function scanUseServerSourceFile(
  filePath: string,
  sourceText: string
): SecurityAstViolation[] {
  const violations: SecurityAstViolation[] = [];
  const sf = ts.createSourceFile(
    filePath,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );

  const topLevelUseServerStmt = hasUseServerDirective(sf)
    ? sf.statements[0]
    : undefined;

  // Quét toàn bộ AST của mọi tệp để chặn chỉ thị inline `'use server'` trong function/component
  // hoặc đặt sai vị trí đầu tệp action chuẩn.
  function scanInlineUseServer(node: ts.Node): void {
    if (
      isUseServerDirectiveStatement(node) &&
      node !== topLevelUseServerStmt
    ) {
      violations.push({
        rule: 'USE_SERVER_INLINE_DIRECTIVE_FORBIDDEN',
        file: filePath,
        line: getLineNumber(sf, node.getStart(sf)),
        detail:
          'Cấm dùng chỉ thị inline `"use server"` bên trong hàm/component; mọi Server Action bắt buộc nằm trong tệp action chuẩn có `"use server"` ở dòng đầu tiên.',
      });
    }
    ts.forEachChild(node, scanInlineUseServer);
  }
  scanInlineUseServer(sf);

  if (!topLevelUseServerStmt) {
    return violations;
  }

  // Thu thập các biến nội bộ được khởi tạo bởi createAuthenticatedAction / createPreOnboardingAction / createPublicRateLimitedAction
  // và các Zod schema nội bộ để kiểm tra xem có chứa khóa cấm không.
  const gatewayCreatedIdentifiers = new Set<string>();
  const localSchemaForbiddenKeys = new Map<string, string[]>();

  for (const stmt of sf.statements) {
    if (ts.isVariableStatement(stmt) && !hasExportModifier(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (ts.isIdentifier(decl.name) && decl.initializer) {
          if (
            ts.isCallExpression(decl.initializer) &&
            ts.isIdentifier(decl.initializer.expression) &&
            ALLOWED_GATEWAY_FACTORY_NAMES.has(decl.initializer.expression.text)
          ) {
            gatewayCreatedIdentifiers.add(decl.name.text);
          }

          const propNames = new Set<string>();
          collectObjectPropertyNamesInTypeOrInitializer(
            decl.initializer,
            propNames
          );
          const forbidden = Array.from(propNames).filter((k) =>
            FORBIDDEN_CLIENT_PARAM_NAMES.has(k)
          );
          if (forbidden.length > 0) {
            localSchemaForbiddenKeys.set(decl.name.text, forbidden);
          }
        }
      }
    }
  }

  for (const stmt of sf.statements) {
    // Cho phép `export type ...` và `export interface ...` (TypeScript xóa hoàn toàn khi compile)
    if (ts.isTypeAliasDeclaration(stmt) || ts.isInterfaceDeclaration(stmt)) {
      continue;
    }

    if (ts.isExportDeclaration(stmt)) {
      if (stmt.moduleSpecifier) {
        violations.push({
          rule: 'USE_SERVER_REEXPORT_FORBIDDEN',
          file: filePath,
          line: getLineNumber(sf, stmt.getStart(sf)),
          detail:
            'Cấm dùng ExportDeclaration dạng re-export (`export { ... } from ...` hoặc `export * from ...`) trong tệp `"use server"`.',
        });
        continue;
      }
      if (stmt.isTypeOnly) {
        continue;
      }
      violations.push({
        rule: 'USE_SERVER_EXPORT_NOT_ASYNC_ACTION',
        file: filePath,
        line: getLineNumber(sf, stmt.getStart(sf)),
        detail:
          'Cấm dùng `export { ... }` hoặc `export *` cho giá trị runtime trong tệp `"use server"`.',
      });
      continue;
    }

    if (!hasExportModifier(stmt)) {
      continue;
    }

    if (!ts.isFunctionDeclaration(stmt) || !hasAsyncModifier(stmt) || !stmt.name) {
      violations.push({
        rule: 'USE_SERVER_EXPORT_NOT_ASYNC_ACTION',
        file: filePath,
        line: getLineNumber(sf, stmt.getStart(sf)),
        detail:
          'Mọi runtime export trong tệp `"use server"` bắt buộc phải là `export async function <name>Action(...)`.',
      });
      continue;
    }

    const fnName = stmt.name.text;
    if (FORBIDDEN_ACTION_NAME_REGEX.test(fnName) || !fnName.endsWith('Action')) {
      violations.push({
        rule: 'USE_SERVER_FORBIDDEN_HELPER_NAME',
        file: filePath,
        line: getLineNumber(sf, stmt.name.getStart(sf)),
        detail: `Hàm "${fnName}" trong tệp "use server" phải kết thúc bằng "Action" và cấm mang hậu tố nội bộ (*ForUser/*ForIdentity/*InDatabase).`,
      });
    }

    // Kiểm tra tham số hàm và kiểu inline của tham số
    for (const param of stmt.parameters) {
      const paramNames = new Set<string>();
      if (ts.isIdentifier(param.name)) {
        paramNames.add(param.name.text);
      } else {
        collectObjectPropertyNamesInTypeOrInitializer(param.name, paramNames);
      }
      if (param.type) {
        collectObjectPropertyNamesInTypeOrInitializer(param.type, paramNames);
      }
      if (param.initializer) {
        paramNames.add('__default_initializer_check__');
        if (
          ts.isIdentifier(param.initializer) &&
          FORBIDDEN_CLIENT_PARAM_NAMES.has(param.initializer.text)
        ) {
          paramNames.add(param.initializer.text);
        }
      }

      for (const pName of paramNames) {
        if (FORBIDDEN_CLIENT_PARAM_NAMES.has(pName)) {
          violations.push({
            rule: 'USE_SERVER_FORBIDDEN_PARAM_NAME',
            file: filePath,
            line: getLineNumber(sf, param.getStart(sf)),
            detail: `Server Action "${fnName}" chứa tham số/thuộc tính bị cấm "${pName}" (nguy cơ IDOR / DB injection từ Client).`,
          });
        }
      }
    }

    // Kiểm tra thân hàm bắt buộc đi qua Action Gateway
    const bodyStmts = stmt.body?.statements ?? [];
    const singleStmt = bodyStmts.length === 1 ? bodyStmts[0] : undefined;
    let validGatewayCall: ts.CallExpression | null = null;

    if (singleStmt && ts.isReturnStatement(singleStmt) && singleStmt.expression) {
      const expr = ts.isAwaitExpression(singleStmt.expression)
        ? singleStmt.expression.expression
        : singleStmt.expression;

      if (ts.isCallExpression(expr) && ts.isIdentifier(expr.expression)) {
        const callee = expr.expression.text;
        if (
          ALLOWED_GATEWAY_EXEC_NAMES.has(callee) ||
          gatewayCreatedIdentifiers.has(callee)
        ) {
          validGatewayCall = expr;
        }
      }
    }

    if (!validGatewayCall) {
      violations.push({
        rule: 'USE_SERVER_BYPASSES_GATEWAY',
        file: filePath,
        line: getLineNumber(sf, stmt.getStart(sf)),
        detail: `Server Action "${fnName}" không đi qua cổng chuẩn hóa Action Gateway (executeAuthenticatedAction / executePreOnboardingAction / executePublicRateLimitedAction).`,
      });
      continue;
    }

    // Nếu gọi execute*Action(config, schema, ...), kiểm tra schema không chứa khóa cấm
    const schemaArg = validGatewayCall.arguments[1];
    if (schemaArg) {
      if (ts.isIdentifier(schemaArg)) {
        const badKeys = localSchemaForbiddenKeys.get(schemaArg.text);
        if (badKeys && badKeys.length > 0) {
          violations.push({
            rule: 'USE_SERVER_FORBIDDEN_PARAM_NAME',
            file: filePath,
            line: getLineNumber(sf, schemaArg.getStart(sf)),
            detail: `Schema "${schemaArg.text}" của "${fnName}" chứa thuộc tính cấm: ${badKeys.join(', ')}.`,
          });
        }
      } else {
        const inlineProps = new Set<string>();
        collectObjectPropertyNamesInTypeOrInitializer(schemaArg, inlineProps);
        for (const p of inlineProps) {
          if (FORBIDDEN_CLIENT_PARAM_NAMES.has(p)) {
            violations.push({
              rule: 'USE_SERVER_FORBIDDEN_PARAM_NAME',
              file: filePath,
              line: getLineNumber(sf, schemaArg.getStart(sf)),
              detail: `Inline schema của "${fnName}" chứa thuộc tính cấm "${p}".`,
            });
          }
        }
      }
    }
  }

  return violations;
}

function scanAnyAndTsIgnore(
  filePath: string,
  sourceText: string
): SecurityAstViolation[] {
  const violations: SecurityAstViolation[] = [];
  const sf = ts.createSourceFile(
    filePath,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );

  const lines = sourceText.split(/\r?\n/);
  lines.forEach((lineText, idx) => {
    if (/@ts-ignore|@ts-nocheck/.test(lineText)) {
      violations.push({
        rule: 'FORBIDDEN_ANY_OR_TS_IGNORE',
        file: filePath,
        line: idx + 1,
        detail: 'Cấm sử dụng `@ts-ignore` hoặc `@ts-nocheck`.',
      });
    }
  });

  function visit(node: ts.Node) {
    if (node.kind === ts.SyntaxKind.AnyKeyword) {
      violations.push({
        rule: 'FORBIDDEN_ANY_OR_TS_IGNORE',
        file: filePath,
        line: getLineNumber(sf, node.getStart(sf)),
        detail: 'Cấm sử dụng kiểu `any` tường minh.',
      });
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);

  return violations;
}

function parseEnvExampleKeys(envExamplePath: string): string[] {
  const raw = fs.readFileSync(envExamplePath, 'utf8');
  const keys: string[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const match = /^([A-Z0-9_]+)=/.exec(trimmed);
    if (match?.[1]) {
      keys.push(match[1]);
    }
  }
  return keys;
}

function parseEnvSchemaKeysFromAst(envTsPath: string): string[] {
  const raw = fs.readFileSync(envTsPath, 'utf8');
  const sf = ts.createSourceFile(
    envTsPath,
    raw,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS
  );
  const keys: string[] = [];

  function visit(node: ts.Node) {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === 'serverEnvSchema' &&
      node.initializer
    ) {
      function findZObject(n: ts.Node) {
        if (
          ts.isCallExpression(n) &&
          ts.isPropertyAccessExpression(n.expression) &&
          n.expression.name.text === 'object' &&
          n.arguments[0] &&
          ts.isObjectLiteralExpression(n.arguments[0])
        ) {
          for (const prop of n.arguments[0].properties) {
            if (ts.isPropertyAssignment(prop) && ts.isIdentifier(prop.name)) {
              keys.push(prop.name.text);
            }
          }
        }
        ts.forEachChild(n, findZObject);
      }
      findZObject(node.initializer);
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
  return keys;
}

export function runFullSecurityAstAudit(projectRoot = process.cwd()): {
  ok: boolean;
  checkedFilesCount: number;
  useServerFilesCount: number;
  violations: SecurityAstViolation[];
} {
  const srcDir = path.join(projectRoot, 'src');
  const scriptsDir = path.join(projectRoot, 'scripts');
  const workflowsDir = path.join(projectRoot, '.github', 'workflows');

  const srcFiles = walkFiles(srcDir, new Set(['.ts', '.tsx']));
  const scriptFiles = walkFiles(scriptsDir, new Set(['.ts', '.mjs'])).filter(
    (f) => path.basename(f) !== 'verify-security-ast.ts'
  );
  const workflowFiles = walkFiles(workflowsDir, new Set(['.yml', '.yaml']));

  const violations: SecurityAstViolation[] = [];
  let useServerFilesCount = 0;

  for (const file of srcFiles) {
    const content = fs.readFileSync(file, 'utf8');
    const rel = path.relative(projectRoot, file).replace(/\\/g, '/');
    const sf = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true);
    if (hasUseServerDirective(sf)) {
      useServerFilesCount += 1;
    }
    violations.push(...scanUseServerSourceFile(rel, content));
    violations.push(...scanAnyAndTsIgnore(rel, content));
  }

  // Kiểm tra đồng bộ & chống Placebo giữa `.env.example` và `src/lib/env.ts`
  const envExamplePath = path.join(projectRoot, '.env.example');
  const envTsPath = path.join(projectRoot, 'src', 'lib', 'env.ts');
  const envExampleKeys = parseEnvExampleKeys(envExamplePath);
  const schemaKeys = parseEnvSchemaKeysFromAst(envTsPath).filter(
    (k) => k !== 'NODE_ENV'
  );

  const exampleSet = new Set(envExampleKeys);
  const schemaSet = new Set(schemaKeys);

  for (const k of exampleSet) {
    if (!schemaSet.has(k)) {
      violations.push({
        rule: 'ENV_SCHEMA_DRIFT',
        file: '.env.example',
        line: 1,
        detail: `Biến "${k}" có trong .env.example nhưng chưa khai báo trong serverEnvSchema (src/lib/env.ts).`,
      });
    }
  }
  for (const k of schemaSet) {
    if (!exampleSet.has(k)) {
      violations.push({
        rule: 'ENV_SCHEMA_DRIFT',
        file: 'src/lib/env.ts',
        line: 1,
        detail: `Biến "${k}" có trong serverEnvSchema nhưng thiếu trong .env.example.`,
      });
    }
  }

  // Ghép toàn bộ văn bản runtime bên ngoài `src/lib/env.ts` và `src/app/api/health/route.ts`
  const excludedForPlaceboCheck = new Set([
    path.normalize(envTsPath),
    path.normalize(path.join(projectRoot, 'src', 'app', 'api', 'health', 'route.ts')),
  ]);

  const combinedRuntimeCorpus = [
    ...srcFiles.filter((f) => !excludedForPlaceboCheck.has(path.normalize(f))),
    ...scriptFiles,
    ...workflowFiles,
    path.join(projectRoot, 'next.config.ts'),
    path.join(projectRoot, 'drizzle.config.ts'),
  ]
    .filter((f) => fs.existsSync(f))
    .map((f) => fs.readFileSync(f, 'utf8'))
    .join('\n');

  for (const key of schemaSet) {
    const wordRegex = new RegExp(`\\b${key}\\b`);
    if (!wordRegex.test(combinedRuntimeCorpus)) {
      violations.push({
        rule: 'PLACEBO_ENV_VAR',
        file: 'src/lib/env.ts',
        line: 1,
        detail: `Phát hiện biến môi trường Placebo "${key}": chỉ được khai báo/echo mà không có bất kỳ module nghiệp vụ nào đọc!`,
      });
    }
  }

  return {
    ok: violations.length === 0,
    checkedFilesCount: srcFiles.length,
    useServerFilesCount,
    violations,
  };
}

const isCliEntrypoint =
  process.argv[1] &&
  path.resolve(process.argv[1]) ===
    path.resolve(process.cwd(), 'scripts/verify-security-ast.ts');

if (isCliEntrypoint) {
  const report = runFullSecurityAstAudit();
  if (!report.ok) {
    console.error(
      `\n❌ [verify:security-ast] PHÁT HIỆN ${report.violations.length} VI PHẠM HIẾN PHÁP BẢO MẬT:`
    );
    for (const v of report.violations) {
      console.error(`  - [${v.rule}] ${v.file}:${v.line} -> ${v.detail}`);
    }
    process.exit(1);
  }

  console.log(
    `✅ [verify:security-ast] XANH TUYỆT ĐỐI: Đã quét ${report.checkedFilesCount} tệp nguồn (${report.useServerFilesCount} tệp 'use server'), 0 rò rỉ Action, 0 biến Placebo, 0 any/@ts-ignore.`
  );
}
