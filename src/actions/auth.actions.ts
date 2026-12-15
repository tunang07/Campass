'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { z } from 'zod';
import { db } from '@/db';
import { updateStorefrontCacheTags } from '@/lib/cache';
import { LOCAL_DEMO_COOKIE_NAME } from '@/lib/auth/local-session';
import { getEnv } from '@/lib/env';
import {
  createAuthenticatedAction,
  executeAuthenticatedAction,
  executePreOnboardingAction,
  executePublicRateLimitedAction,
} from '@/lib/security/action-gateway';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import {
  completeOnboardingForIdentity,
  eraseAccountPiiInDatabase,
  LastActiveAdminDeletionError,
  onboardingSchema,
  requestEduVerificationOtpForUser,
  signInLocalDemoAccount,
  signInLocalDemoSchema,
  signOutCurrentSession,
  updateProfileSchema,
  updateUserProfileForUser,
  verifyEduVerificationOtpForUser,
  type OnboardingInput,
  type SignInLocalDemoInput,
  type UpdateProfileInput,
} from '@/modules/identity';
import {
  updateMyPayoutBankSchema,
  updatePayoutBankForUser,
  type PayoutBankSummaryDto,
  type UpdateMyPayoutBankInput,
} from '@/modules/payments';
import { actionErr, actionOk, type ActionResult } from '@/types/actions';

export type {
  OnboardingInput,
  PayoutBankSummaryDto,
  SignInLocalDemoInput,
  UpdateMyPayoutBankInput,
  UpdateProfileInput,
};

export async function completeOnboardingAction(
  rawInput: OnboardingInput
): Promise<
  ActionResult<{ userId: string; username: string; ageTier: string }>
> {
  return executePreOnboardingAction(
    {
      actionName: 'auth.complete_onboarding',
      rateLimit: { limit: 15, windowSeconds: 300 },
      ipRateLimit: { limit: 60, windowSeconds: 300 },
      requireTurnstile: true,
      extractTurnstileToken: (input) => input.turnstileToken,
    },
    onboardingSchema,
    rawInput,
    async ({ identity, input }) => {
      const res = await completeOnboardingForIdentity(
        { id: identity.userId, email: identity.email },
        input,
        db
      );
      if (res.ok) {
        revalidatePath('/');
        revalidatePath('/dashboard/profile');
      }
      return res;
    }
  );
}

export async function updateProfileAction(
  rawInput: UpdateProfileInput
): Promise<ActionResult<{ updated: true; hasEncryptedPhone: boolean }>> {
  return executeAuthenticatedAction(
    {
      actionName: 'auth.update_profile',
      rateLimit: { limit: 20, windowSeconds: 300 },
    },
    updateProfileSchema,
    rawInput,
    async ({ user, input }) => {
      const res = await updateUserProfileForUser(user.id, input, db);
      if (res.ok) {
        updateStorefrontCacheTags({
          profileUsername: user.username,
        });
        revalidatePath('/dashboard/profile');
        revalidatePath(`/u/${user.username.toLowerCase()}`);
      }
      return res;
    }
  );
}

const updateMyPayoutBankGateway = createAuthenticatedAction(
  {
    actionName: 'auth.update_payout_bank',
    rateLimit: { limit: 15, windowSeconds: 300 },
    ipRateLimit: { limit: 120, windowSeconds: 300 },
  },
  updateMyPayoutBankSchema,
  async ({ user, input }) => {
    const res = await updatePayoutBankForUser(user.id, input, db);
    if (res.ok) {
      revalidatePath('/dashboard/profile');
    }
    return res;
  }
);

export async function updateMyPayoutBankAction(
  rawInput: UpdateMyPayoutBankInput
): Promise<ActionResult<PayoutBankSummaryDto>> {
  return updateMyPayoutBankGateway(rawInput);
}

const deleteAccountConfirmationSchema = z
  .string()
  .trim()
  .min(1, 'Vui lòng nhập cụm từ xác nhận xóa tài khoản.')
  .max(64);

export async function permanentlyDeleteAccountAction(
  confirmationWord: string
): Promise<ActionResult<{ erased: true; deletedImageCount: number }>> {
  return executePreOnboardingAction(
    {
      actionName: 'auth.permanently_delete_account',
      rateLimit: { limit: 5, windowSeconds: 3600 },
    },
    deleteAccountConfirmationSchema,
    confirmationWord,
    async ({ identity, input }) => {
      if (input.toUpperCase() !== 'XOA TAI KHOAN') {
        return actionErr(
          'VALIDATION_ERROR',
          'Vui lòng nhập chính xác cụm từ XOA TAI KHOAN để xác nhận xóa vĩnh viễn.'
        );
      }

      let result: { deletedImageCount: number; authUserDeleted: boolean };
      try {
        result = await eraseAccountPiiInDatabase(identity.userId, db);
      } catch (err) {
        if (err instanceof LastActiveAdminDeletionError) {
          return actionErr('CONFLICT', err.message);
        }
        throw err;
      }

      const cookieStore = await cookies();
      cookieStore.delete(LOCAL_DEMO_COOKIE_NAME);

      const env = getEnv();
      if (!env.NEXT_PUBLIC_SUPABASE_URL.includes('campass-demo.supabase.co')) {
        try {
          const supabase = await createSupabaseServerClient();
          await supabase.auth.signOut();
        } catch {
          // Bỏ qua lỗi mạng khi đăng xuất
        }
      }

      updateStorefrontCacheTags({
        home: true,
      });
      revalidatePath('/');
      return actionOk({
        erased: true,
        deletedImageCount: result.deletedImageCount,
      });
    }
  );
}

const requestEduOtpInputSchema = z.object({
  rawEduEmail: z.string().trim().min(5).max(254),
  turnstileToken: z.string().max(4096).optional(),
});

export async function requestEduVerificationOtpAction(
  rawEduEmail: string,
  turnstileToken?: string
): Promise<
  ActionResult<{
    sentTo: string;
    mode: 'console' | 'brevo_live' | 'resend_live' | 'oci_smtp_live';
    devPreviewOtp?: string;
  }>
> {
  return executeAuthenticatedAction(
    {
      actionName: 'auth.request_edu_otp',
      rateLimit: {
        limit: 5,
        windowSeconds: 3600,
        message:
          'Bạn đã yêu cầu gửi mã OTP quá 5 lần/giờ. Vui lòng thử lại sau.',
      },
      ipRateLimit: {
        limit: 60,
        windowSeconds: 3600,
        message:
          'Mạng khu vực hiện đang gửi quá nhiều yêu cầu OTP cùng lúc. Vui lòng chờ ít phút.',
      },
      requireTurnstile: true,
      extractTurnstileToken: (parsed) => parsed.turnstileToken,
    },
    requestEduOtpInputSchema,
    { rawEduEmail, turnstileToken },
    async ({ user, input }) =>
      requestEduVerificationOtpForUser(
        { id: user.id, fullName: user.fullName },
        input.rawEduEmail,
        db
      )
  );
}

const verifyEduOtpSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'Mã OTP phải gồm đúng 6 chữ số.');

export async function verifyEduVerificationOtpAction(
  otpCodeInput: string
): Promise<ActionResult<{ eduEmail: string }>> {
  return executeAuthenticatedAction(
    {
      actionName: 'auth.verify_edu_otp',
      rateLimit: {
        limit: 15,
        windowSeconds: 900,
        message:
          'Bạn đã thử xác thực OTP quá nhiều lần. Vui lòng chờ 15 phút rồi thử lại.',
      },
      ipRateLimit: { limit: 120, windowSeconds: 900 },
    },
    verifyEduOtpSchema,
    otpCodeInput,
    async ({ user, input }) => {
      const res = await verifyEduVerificationOtpForUser(user.id, input, db);
      if (res.ok) {
        updateStorefrontCacheTags({
          home: true,
          profileUsername: user.username,
        });
        revalidatePath('/dashboard/verification');
        revalidatePath('/dashboard/profile');
        revalidatePath('/dashboard/camcoin');
        revalidatePath(`/u/${user.username.toLowerCase()}`);
      }
      return res;
    }
  );
}

export async function signInLocalDemoAccountAction(
  params: SignInLocalDemoInput
): Promise<ActionResult<{ redirectTo: string }>> {
  return executePublicRateLimitedAction(
    {
      actionName: 'auth.signin_local_demo',
      ipRateLimit: { limit: 30, windowSeconds: 60 },
    },
    signInLocalDemoSchema,
    params,
    async ({ input }) => signInLocalDemoAccount(input, db)
  );
}

const emptyInputSchema = z.undefined();

export async function signOutAction(): Promise<
  ActionResult<{ signedOut: true }>
> {
  return executePublicRateLimitedAction(
    {
      actionName: 'auth.signout',
      ipRateLimit: { limit: 30, windowSeconds: 60 },
    },
    emptyInputSchema,
    undefined,
    async () => {
      const res = await signOutCurrentSession();
      revalidatePath('/');
      return res;
    }
  );
}
