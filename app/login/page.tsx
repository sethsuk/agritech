"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { clearDrafts } from "@/lib/client/drafts";
import { clearScan } from "@/lib/client/scanContext";
import { forgetUser, rememberUser, storedLangFor, takePreLoginPick, useLang, useT } from "@/lib/i18n/LanguageContext";
import { toAuthPassword } from "@/lib/auth/pin";
import { LanguageToggle } from "@/components/LanguageToggle";
import { FormField } from "@/components/FormField";
import type { Lang } from "@/lib/i18n/t";
import { personName } from "@/lib/personName";

/** Workers have no email: "worker1" signs in as worker1@farm.local. */
const toEmail = (id: string) => {
  const v = id.trim().toLowerCase();
  return v.includes("@") ? v : `${v}@farm.local`;
};

export default function LoginPage() {
  return (
    <Suspense>
      <Login />
    </Suspense>
  );
}

function Login() {
  const router = useRouter();
  const params = useSearchParams();
  const { tr } = useT();
  const { setLang, applyLang } = useLang();
  const queryClient = useQueryClient();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Workers sign in with a 4–6 digit PIN: open the number pad by default. Managers'
  // passwords have letters — one tap switches the keyboard. TODO: every account moves to
  // a numeric PIN later (see CLAUDE.md "Planned: PINs for everyone"); then drop this toggle.
  const [letters, setLetters] = useState(false);
  const inactive = params.get("reason") === "inactive";
  const [signedInAs, setSignedInAs] = useState<string | null>(null);

  // A deactivated worker bounced here by the layout still has a session — end it.
  useEffect(() => {
    if (inactive) { forgetUser(); createClient().auth.signOut(); return; }
    // Already signed in (e.g. the app was reopened from a saved /login link): offer a one-tap
    // "continue" instead of making them type the PIN again (farm report, Dec 2026). Not an
    // automatic jump — farm phones are shared, and the next person must still be able to sign in.
    const supabase = createClient();
    supabase.auth.getUser().then(async ({ data }) => {
      if (!data.user) return;
      const { data: me } = await supabase.from("users").select("display_name, display_name_en").eq("id", data.user.id).maybeSingle();
      setSignedInAs((me ? personName(me) : "") || (data.user.email?.replace(/@farm\.local$/, "") ?? ""));
    });
  }, [inactive]);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // Read the inputs at submit time (uncontrolled): on a slow phone people start typing
    // before the page has finished loading, and controlled inputs dropped that text.
    const form = new FormData(e.currentTarget);
    const username = String(form.get("username") ?? "").trim();
    const password = String(form.get("password") ?? "");
    if (!username || !password) {
      setError(tr("loginMissing"));
      return;
    }

    setLoading(true);
    setError(null);
    const supabase = createClient();
    const { data, error: authError } = await supabase.auth.signInWithPassword({
      email: toEmail(username),
      password: toAuthPassword(password), // 4–6 digit PINs are stored prefixed — lib/auth/pin.ts
    });

    if (authError || !data.user) {
      // Inline, next to the form — not a toast that vanishes in 3 seconds.
      setError(authError?.message.toLowerCase().includes("banned") ? tr("err_account_inactive") : tr("loginError"));
      setLoading(false);
      return;
    }

    // Language follows the person (shared phones — see LanguageContext): a language just
    // picked on this screen, else their own earlier pick on this phone, else the one
    // their manager set.
    const picked = takePreLoginPick();
    rememberUser(data.user.id);
    const own = storedLangFor(data.user.id);
    if (picked) setLang(picked);
    else if (own) applyLang(own);
    else {
      const { data: worker } = await supabase.from("workers").select("language").eq("worker_id", data.user.id).maybeSingle();
      if (worker?.language) applyLang(worker.language as Lang);
    }

    // Nothing cached from whoever used this phone before may leak into this session.
    queryClient.clear();
    clearDrafts(data.user.id); // keeps this person's own unsent forms (e.g. after a session expired)
    clearScan();
    router.push("/");
    router.refresh();
  }

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-primary-tint px-4">
      <div className="w-full max-w-sm">
        <div className="mb-4 flex justify-center">
          <LanguageToggle size="worker" />
        </div>

        <div className="mb-8 text-center">
          <div aria-hidden className="mb-3 text-6xl">🌳</div>
          <h1 className="text-2xl font-bold text-ink">{tr("loginTitle")}</h1>
          <p className="mt-1 text-sm text-muted">{tr("loginSubtitle")}</p>
        </div>

        {inactive && (
          <p role="alert" className="mb-4 rounded-lg border border-warning bg-warning-tint p-3 text-sm font-semibold text-warning-ink">
            {tr("err_account_inactive")}
          </p>
        )}

        {signedInAs !== null && !inactive && (
          <div className="mb-4 rounded-lg border-2 border-primary bg-primary-tint p-4" data-testid="already-signed-in">
            <p className="text-base font-semibold text-primary-ink">{tr("alreadySignedInAs", { name: signedInAs })}</p>
            <button type="button" onClick={() => router.replace("/")}
              className="mt-3 h-15 w-full rounded-lg bg-primary text-lg font-semibold text-white active:bg-primary-press">
              {tr("continueAsSignedIn")}
            </button>
            <p className="mt-2 text-sm text-primary-ink">{tr("orSignInAsSomeoneElse")}</p>
          </div>
        )}

        {/* method="post": handleSubmit normally does the sign-in, but if this form is ever tapped
            before the page's code has loaded, the browser submits it itself — and the default
            (GET) would put the PIN in the address, so in the phone's history (T-105). */}
        <form method="post" onSubmit={handleSubmit} className="space-y-4 rounded-lg border border-line bg-surface p-6">
          <FormField htmlFor="login-username" label={tr("usernameOrEmailLabel")} hint={tr("usernameOrEmailHint")}>
            <input
              id="login-username"
              name="username"
              type="text"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              className="h-12 w-full rounded-lg border border-line px-4 text-base focus:border-primary focus:outline-none"
            />
          </FormField>

          <FormField htmlFor="login-password" label={tr("passwordLabel")} error={error ?? undefined}>
            <input
              id="login-password"
              name="password"
              type="password"
              inputMode={letters ? "text" : "numeric"}
              autoComplete="current-password"
              aria-invalid={!!error || undefined}
              className="h-12 w-full rounded-lg border border-line px-4 text-base focus:border-primary focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setLetters((v) => !v)}
              className="mt-2 min-h-11 text-sm font-semibold text-primary-ink underline sm:min-h-0"
            >
              {letters ? tr("keyboardNumbers") : tr("keyboardLetters")}
            </button>
          </FormField>

          <button
            type="submit"
            disabled={loading}
            className="h-12 w-full rounded-lg bg-primary text-base font-semibold text-white transition active:bg-primary-press disabled:bg-surface-press"
          >
            {loading ? tr("loginLoading") : tr("loginButton")}
          </button>
        </form>
      </div>
    </main>
  );
}
