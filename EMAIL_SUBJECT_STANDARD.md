# Gershon.AI email subject standard (approved by Olivier, 2026-12-01)

Every email sent by a Gershon app or a Claude scheduled task uses:

    TOOL by Gershon.AI - CLIENT - What the email is about - Major elements

- Separator between the 4 parts: " - " (space, hyphen, space).
- Inside "Major elements", items are separated by " · ".
- TOOL: Radar, Linalysis, Gauge, NexaShare, Publish, Social, Talking Points, Events,
  Matrix, Safety, Task, Finance, Client Results, Campaigns, Claude.
- CLIENT: the company name (never a person's name — the person goes in Major elements).
  "All clients" for multi-client emails; "Gershon Consulting" for Gershon's own operations.
- What: short noun phrase with the period, e.g. "November 2026 report", "Daily report Nov 27".
- Major elements: the 1–3 key figures. A problem starts with "⚠ ".
- No prefixes in the subject: task numbers ([28]), codes ([PUB-202]), "[Held — not sent to client]",
  "TEST" go in the email footer instead (e.g. "Task #28 · held, not sent to client").
- Applies to new emails from 2026-12-01 onward; past emails are not resent.

Examples:
- Radar by Gershon.AI - All clients - November 2026 report - 3,116 prospects · 7/19 accounts producing
- Social by Gershon.AI - WALLIX - November 2026 results - 138% of posting objective
- Claude by Gershon.AI - Gershon Consulting - Nightly push Dec 1 - 8 ready to test

Helper (copy into the repo, use for every subject):

```ts
export function gaSubject(tool: string, client: string | null | undefined, what: string, elements: Array<string | null | undefined | false> = []): string {
  const clean = (s: unknown) => String(s ?? '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
  const els = elements.map(clean).filter(Boolean).join(' · ');
  return [`${clean(tool)} by Gershon.AI`, clean(client) || 'Gershon Consulting', clean(what), els].filter(Boolean).join(' - ');
}
```
