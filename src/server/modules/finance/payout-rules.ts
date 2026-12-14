import type { AuthContext } from "@/server/auth/session";
import { assertPermission } from "@/server/authorization/policy";
import {
  BusinessRuleError,
  ConflictError,
  ValidationError,
} from "@/server/http/errors";

export function assertCanApprovePayout(
  ctx: AuthContext,
  preparedByUserId: string | null | undefined
): void {
  assertPermission(ctx, "finance:approve_payouts");
  if (preparedByUserId && preparedByUserId === ctx.userId) {
    throw new BusinessRuleError(
      "Dual control required: the user who prepared a payout cannot approve it."
    );
  }
}

export function assertPayoutVersionMatch(
  currentVersion: number,
  expectedVersion: number | undefined
): void {
  if (expectedVersion === undefined) {
    throw new ValidationError("expectedVersion is required for payout approval", [
      { field: "expectedVersion", message: "Provide the current payout version" },
    ]);
  }
  if (currentVersion !== expectedVersion) {
    throw new ConflictError(
      "Payout was modified by another user; refresh and retry."
    );
  }
}
