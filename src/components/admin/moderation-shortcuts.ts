/**
 * Phím tắt kiểm duyệt (A / R / W) PHẢI tự vô hiệu hóa khi người trực đang gõ chữ:
 * focus nằm trong `input`, `textarea`, `select` hoặc phần tử `contentEditable`.
 *
 * Viết theo kiểu duck-typing (không phụ thuộc DOM global) để kiểm thử được trong môi trường Node.
 */
export function isEditableShortcutTarget(target: unknown): boolean {
  if (!target || typeof target !== 'object') {
    return false;
  }

  const el = target as {
    tagName?: unknown;
    isContentEditable?: unknown;
    getAttribute?: (name: string) => string | null;
  };

  const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  if (el.isContentEditable === true) {
    return true;
  }
  if (typeof el.getAttribute === 'function') {
    const attr = el.getAttribute('contenteditable');
    if (attr !== null && attr.toLowerCase() !== 'false') {
      return true;
    }
  }
  return false;
}

export type ModerationShortcut = 'APPROVE' | 'REMOVE' | 'WARN' | 'NEXT' | 'PREV';

/**
 * Chuyển KeyboardEvent thành lệnh phím tắt; trả `null` nếu phải bỏ qua
 * (đang gõ chữ, có phím bổ trợ Ctrl/Meta/Alt, hoặc phím không thuộc bảng phím tắt).
 */
export function resolveModerationShortcut(event: {
  key: string;
  target: unknown;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  isComposing?: boolean;
}): ModerationShortcut | null {
  if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) {
    return null;
  }
  if (isEditableShortcutTarget(event.target)) {
    return null;
  }

  const key = event.key.toLowerCase();
  switch (key) {
    case 'a':
      return 'APPROVE';
    case 'r':
      return 'REMOVE';
    case 'w':
      return 'WARN';
    case 'j':
    case 'arrowdown':
      return 'NEXT';
    case 'k':
    case 'arrowup':
      return 'PREV';
    default:
      return null;
  }
}
