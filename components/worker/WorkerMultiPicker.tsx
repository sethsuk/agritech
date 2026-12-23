"use client";

import { useEffect, useMemo, useState } from "react";
import type { TaskFieldOption } from "@/types/database";
import { useT } from "@/lib/i18n/LanguageContext";
import { SelectedCheck } from "./SelectedCheck";
import { useSignedInId } from "./SignedInContext";

/**
 * "Who did it" (042): tick everyone who did the work — many jobs take several people, and
 * each one ticked gets the job in their stats. Lists the recorder's team first (a
 * supervisor's workers, or a worker's teammates and their supervisor), the recorder ticked
 * to start with; everyone else is one tap away. Value: worker ids, in list order.
 */
export function WorkerMultiPicker({
  options, value, onChange,
}: { options: TaskFieldOption[]; value: string[]; onChange: (v: string[]) => void; /** Unused: the field card is the labelled group. */ labelledBy?: string }) {
  const { tr } = useT();
  const me = useSignedInId();
  const [showAll, setShowAll] = useState(false);

  const { team, others } = useMemo(() => {
    const active = options.filter((o) => !o.inactive || value.includes(o.value));
    const mine = active.find((o) => o.value === me);
    // A supervisor's team: people whose supervisor is them. A worker's: their supervisor's team
    // and that supervisor. Nobody to group by (owner, no supervisor): everyone is the list.
    const lead = active.some((o) => o.supervisor === me) ? me : mine?.supervisor ?? null;
    const inTeam = (o: TaskFieldOption) => lead !== null && (o.value === lead || o.supervisor === lead || o.value === me);
    const t = lead === null ? active : active.filter(inTeam);
    const meFirst = [...t.filter((o) => o.value === me), ...t.filter((o) => o.value !== me)];
    return { team: meFirst, others: lead === null ? [] : active.filter((o) => !inTeam(o)) };
  }, [options, me, value]);

  // Start with the recorder ticked (a fresh form only).
  useEffect(() => {
    if (value.length === 0 && me && options.some((o) => o.value === me)) onChange([me]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, options.length]);

  const order = [...team, ...others].map((o) => o.value);
  const toggle = (v: string) => {
    const next = value.includes(v) ? value.filter((x) => x !== v) : [...value, v];
    onChange(order.filter((o) => next.includes(o)));
  };
  const othersTicked = others.filter((o) => value.includes(o.value)).length;
  const shown = showAll || othersTicked > 0 ? [...team, ...others] : team;

  return (
    <div>
      <p className="mb-2 text-sm text-muted" aria-live="polite">{tr("doersPicked", { n: value.length })}</p>
      {/* The field card is already the labelled group; a second one with the same name confuses screen readers. */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {shown.map((opt) => {
          const on = value.includes(opt.value);
          return (
            <button
              key={opt.value}
              type="button"
              role="checkbox"
              aria-checked={on}
              onClick={() => toggle(opt.value)}
              data-testid={`doer-${opt.value}`}
              className={`relative flex min-h-15 items-center gap-2 rounded-lg px-3 py-2 pr-9 text-left ${
                on ? "bg-primary-tint ring-2 ring-primary text-primary-ink" : "bg-surface-alt text-body"
              }`}
            >
              {on && <SelectedCheck />}
              <span aria-hidden className="text-xl">{opt.icon}</span>
              <span className="text-base font-semibold">
                {opt.label.th}{opt.value === me && <span className="ml-1 text-sm font-normal text-muted">({tr("doersMe")})</span>}
              </span>
            </button>
          );
        })}
      </div>
      {others.length > 0 && !showAll && othersTicked === 0 && (
        <button type="button" onClick={() => setShowAll(true)}
          className="mt-3 min-h-12 w-full rounded-lg border border-dashed border-line px-3 text-base font-semibold text-primary-ink"
          data-testid="doers-show-all">
          {tr("doersShowAll", { n: others.length })}
        </button>
      )}
    </div>
  );
}
