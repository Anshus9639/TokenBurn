"use client";

import { ActionForm } from "@/components/action-form";
import { Field, Input } from "@/components/ui/input";
import type { ActionState } from "@/lib/actions/types";

export function SetupForm({
  action,
  tokenSource,
  tokenFile,
}: {
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
  tokenSource: "env" | "file" | "generated";
  tokenFile: string | null;
}) {
  const tokenHint =
    tokenSource === "env"
      ? "Use the value of TOKENBURN_SETUP_TOKEN configured for this deployment."
      : tokenFile
        ? `Read the one-time token from the application log or from ${tokenFile} on the server. It expires after 24 hours.`
        : "Read the one-time token from the application log. It expires after 24 hours.";

  return (
    <ActionForm
      action={action}
      submitLabel="Create administrator"
      pendingLabel="Creating workspace…"
      className="space-y-4"
    >
      <Field label="One-time setup token" hint={tokenHint}>
        <Input
          name="setupToken"
          type="password"
          autoComplete="off"
          placeholder="Paste the token from the server log"
          required
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Full name">
          <Input name="name" autoComplete="name" placeholder="Ada Lovelace" required />
        </Field>
        <Field label="Organization">
          <Input name="orgName" placeholder="Northwind Labs" required />
        </Field>
      </div>
      <Field label="Email">
        <Input name="email" type="email" autoComplete="email" placeholder="you@company.com" required />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Password" hint="Minimum 10 characters">
          <Input
            name="password"
            type="password"
            autoComplete="new-password"
            placeholder="••••••••••••"
            required
          />
        </Field>
        <Field label="Confirm password">
          <Input
            name="confirmPassword"
            type="password"
            autoComplete="new-password"
            placeholder="••••••••••••"
            required
          />
        </Field>
      </div>
      <Field label="Timezone" hint="IANA name used for budgets and reports">
        <Input name="timezone" defaultValue="UTC" placeholder="UTC" required />
      </Field>
    </ActionForm>
  );
}
