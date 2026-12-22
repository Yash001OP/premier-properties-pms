"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Eye, EyeOff, Lock, Mail, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { BrandLogo } from "@/components/shared/brand-logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest } from "@/lib/api-client";

const loginSchema = z.object({
  email: z.string().email("Enter a valid email address"),
  password: z.string().min(4, "Password must be at least 4 characters"),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export default function LoginPage() {
  const router = useRouter();
  const { signIn, completeMfa, isMockAuth, mfaRequired, mfaSetupRequired } = useAuth();
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [setupSecret, setSetupSecret] = useState<string | null>(null);
  const [setupUri, setSetupUri] = useState<string | null>(null);
  const [mfaSubmitting, setMfaSubmitting] = useState(false);
  const showMfaStep = !isMockAuth && (mfaRequired || mfaSetupRequired || Boolean(setupSecret));

  useEffect(() => {
    if (isMockAuth || !mfaSetupRequired || setupSecret) return;
    let active = true;
    apiRequest<{ secret: string; otpauthUri: string }>("/auth/2fa")
      .then((setup) => {
        if (!active) return;
        setSetupSecret(setup.secret);
        setSetupUri(setup.otpauthUri);
      })
      .catch((err) => {
        if (active) {
          setAuthError(err instanceof Error ? err.message : "Unable to start authenticator setup.");
        }
      });
    return () => {
      active = false;
    };
  }, [isMockAuth, mfaSetupRequired, setupSecret]);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: "",
      password: "",
    },
  });

  const onSubmit = async (values: LoginFormValues) => {
    setAuthError(null);
    try {
      const result = await signIn(values.email, values.password);
      if (!isMockAuth && (result.mfaRequired || result.mfaSetupRequired)) {
        if (result.mfaSetupRequired) {
          const setup = await apiRequest<{ secret: string; otpauthUri: string }>("/auth/2fa");
          setSetupSecret(setup.secret);
          setSetupUri(setup.otpauthUri);
        }
        return;
      }
      toast.success(
        isMockAuth
          ? "Signed in via mock preview adapter"
          : "Signed in to Premier Properties"
      );
      router.push("/dashboard");
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Unable to sign in.");
    }
  };

  const onSubmitMfa = async (event: React.FormEvent) => {
    event.preventDefault();
    setAuthError(null);
    setMfaSubmitting(true);
    try {
      if (mfaSetupRequired || setupSecret) {
        await apiRequest("/auth/2fa?action=confirm", {
          method: "POST",
          body: { code: totpCode },
        });
      } else {
        await apiRequest("/auth/2fa?action=verify", {
          method: "POST",
          body: { code: totpCode },
        });
      }
      await completeMfa();
      toast.success("Signed in to Premier Properties");
      router.push("/dashboard");
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Unable to verify the authenticator code.");
    } finally {
      setMfaSubmitting(false);
    }
  };

  const handleForgotSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetEmail.includes("@")) {
      toast.error("Please enter a valid work email address.");
      return;
    }
    toast.info(
      `Password reset instructions simulated for ${resetEmail} (backend Better Auth integration pending).`
    );
    setResetEmail("");
    setForgotOpen(false);
  };

  return (
    <main className="w-full max-w-[460px]">
      <div className="rounded-2xl border border-[#E5E5E7] bg-white px-7 py-10 shadow-[0_6px_28px_rgba(11,31,59,0.06)] sm:px-10">
        {/* Brand Header matching User Login.png */}
        <div className="flex flex-col items-center text-center">
          <BrandLogo variant="dark" showWordmark />
          <h1 className="mt-7 text-2xl font-semibold tracking-tight text-[#0B1F3B]">
            User Login
          </h1>
          <p className="mt-1.5 text-sm text-[#8A8F98]">Sign in to your account</p>
        </div>

        {showMfaStep ? (
          <form onSubmit={onSubmitMfa} className="mt-7 space-y-4" noValidate>
            {authError && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
              >
                {authError}
              </div>
            )}
            <p className="text-sm text-[#4B5563]">
              {setupSecret
                ? "Add this account to your authenticator app, then enter the 6-digit code."
                : "Enter the 6-digit code from your authenticator app."}
            </p>
            {setupSecret && (
              <div className="rounded-lg bg-[#FAF7F2] px-3 py-2 text-xs text-[#0B1F3B]">
                <p className="font-medium">Authenticator secret</p>
                <p className="mt-1 break-all font-mono">{setupSecret}</p>
                {setupUri && <p className="mt-2 break-all text-[#6B7280]">{setupUri}</p>}
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="login-totp">Authenticator code</Label>
              <Input
                id="login-totp"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                className="h-12 text-[15px]"
                placeholder="123456"
                required
              />
            </div>
            <Button
              type="submit"
              disabled={mfaSubmitting}
              className="h-12 w-full rounded-lg bg-[#0B1F3B] text-base font-semibold text-white hover:bg-[#132F57]"
            >
              {mfaSubmitting ? "Verifying..." : "Verify and continue"}
            </Button>
          </form>
        ) : (
        <form onSubmit={handleSubmit(onSubmit)} className="mt-7 space-y-4" noValidate>
          {authError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
            >
              {authError}
            </div>
          )}

          {/* Email */}
          <div className="space-y-1.5">
            <Label htmlFor="login-email" className="sr-only">
              Email address
            </Label>
            <div className="relative">
              <Mail
                className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-[#6B7280]"
                aria-hidden="true"
              />
              <Input
                id="login-email"
                type="email"
                autoComplete="username"
                spellCheck={false}
                enterKeyHint="next"
                required
                placeholder="Email address"
                className="h-12 pl-11 text-[15px]"
                aria-invalid={Boolean(errors.email)}
                {...register("email")}
              />
            </div>
            {errors.email && (
              <p className="text-xs text-red-600">{errors.email.message}</p>
            )}
          </div>

          {/* Password */}
          <div className="space-y-1.5">
            <Label htmlFor="login-password" className="sr-only">
              Password
            </Label>
            <div className="relative">
              <Lock
                className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-[#6B7280]"
                aria-hidden="true"
              />
              <Input
                id="login-password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                enterKeyHint="done"
                required
                placeholder="Password"
                className="h-12 pl-11 pr-11 text-[15px]"
                aria-invalid={Boolean(errors.password)}
                {...register("password")}
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-[#6B7280] hover:text-[#0B1F3B] cursor-pointer"
              >
                {showPassword ? (
                  <EyeOff className="h-[18px] w-[18px]" aria-hidden="true" />
                ) : (
                  <Eye className="h-[18px] w-[18px]" aria-hidden="true" />
                )}
              </button>
            </div>
            {errors.password && (
              <p className="text-xs text-red-600">{errors.password.message}</p>
            )}
          </div>

          {/* Forgot Password */}
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setForgotOpen(true)}
              className="text-sm font-medium text-[#0B1F3B] underline underline-offset-4 hover:text-[#B08D57] cursor-pointer"
            >
              Forgot Password?
            </button>
          </div>

          {/* Sign In CTA */}
          <Button
            type="submit"
            disabled={isSubmitting}
            className="h-12 w-full rounded-lg bg-[#0B1F3B] text-base font-semibold text-white hover:bg-[#132F57]"
          >
            {isSubmitting ? "Signing In..." : "Sign In"}
          </Button>
        </form>
        )}

        {/* Authorised users footer badge */}
        <div className="mt-6 flex items-center justify-center gap-2 text-sm text-[#8A8F98]">
          <ShieldCheck className="h-4 w-4 text-[#B08D57]" aria-hidden="true" />
          <span>Authorised users only</span>
        </div>

        {isMockAuth && (
          <p className="mt-4 rounded-lg bg-[#FAF7F2] px-3 py-2 text-center text-xs text-[#6E6A63]">
            Frontend mock mode: sign in with any valid email (e.g.{" "}
            <code className="font-mono text-[#0B1F3B]">
              eleanor.vance@premierproperties.co.uk
            </code>
            ) and any 4+ character password.
          </p>
        )}
      </div>

      {/* Forgot Password Dialog */}
      <Dialog open={forgotOpen} onOpenChange={setForgotOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Reset your password</DialogTitle>
            <DialogDescription>
              Enter your Premier Properties work email and we will send password recovery instructions.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleForgotSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="reset-email">Work Email</Label>
              <Input
                id="reset-email"
                type="email"
                required
                autoComplete="email"
                placeholder="name@premierproperties.co.uk"
                value={resetEmail}
                onChange={(e) => setResetEmail(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setForgotOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Send Reset Link</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </main>
  );
}
