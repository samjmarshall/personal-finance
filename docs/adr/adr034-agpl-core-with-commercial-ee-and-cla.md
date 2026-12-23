---
Status: 'Proposed'
Deciders: 'Sam Marshall'
Date: '2026-12-23'
# prettier-ignore
---

# License the core under AGPL-3.0, keep paid-only code in `ee/` under a commercial license, and take outside code only with a CLA

Technical Story: [#200 Launch open sign-up with Households and paid plans](https://github.com/samjmarshall/personal-finance/issues/200)

## Context and Problem Statement

The repo is public and MIT ([#70](https://github.com/samjmarshall/personal-finance/pull/70)). `docs/README.md` § License plans open core like PostHog: paid-only code in `ee/` under a commercial license, everything else MIT.

Two epics pull on that plan. [#194](https://github.com/samjmarshall/personal-finance/issues/194) wants people to fork the app and run it for their own Household. [#200](https://github.com/samjmarshall/personal-finance/issues/200) wants to sell a hosted version. MIT serves the first and undercuts the second: anyone may rebrand the code, close it and sell it, and need only keep the copyright notice. `ee/` doesn't exist yet, so today that covers the whole app.

Two companies with the same problem:

- **PostHog** uses MIT plus `ee/`. A rival can take everything outside `ee/`.
- **Cal.com** used AGPL-3.0 plus `ee/` from 2021. Its `ee/` held Teams, Organizations, Workflows, Insights and SSO. In April 2026 it moved its production code to a private repo, giving security as the reason, and left an MIT edition (Cal.diy) with the paid features removed.

Facts that bear on a switch, as of 2026-12-23:

- Every commit is by the owner or a bot (Renovate, v0, GitHub Actions). No outside person holds copyright, so the owner can relicense alone.
- GitHub shows 0 forks.
- Code already published under MIT stays MIT for anyone who has it.
- The 480 production packages (`pnpm licenses list --prod`) are nearly all MIT, Apache-2.0, ISC or BSD. The copyleft ones are LGPL-3.0 (`heic-to`, `sharp-libvips`) and MPL-2.0 (`lightningcss`). None is known to conflict with AGPL-3.0.

Which license lets people self-host and fork the app, but stops someone selling a closed, rebranded copy of it?

## Decision Drivers

- **No closed copies.** Nobody may rebrand the app, change it and keep the changes secret.
- **Self-hosting stays free.** A forker can run the full core for their own Household with no key and no fee (#194).
- **The owner can sell it.** The owner can host it with `ee/` and sell commercial licenses, including over code others contribute.
- **Switch while it's cheap.** One outside contributor or one popular fork makes a later change much harder.
- **An honest label.** "Open source" means an OSI-approved license.
- **Small surface.** Pre-PMF, one developer. Little legal text and little tooling to keep up.

## Considered Options

1. **MIT core + `ee/`** (today's plan, PostHog's model).
2. **AGPL-3.0 core + `ee/` + CLA** (Cal.com's model, 2021 to 2026).
3. **FSL-1.1** (Sentry's model). Source is public, competing use is banned, and each release turns into Apache-2.0 or MIT after 2 years.
4. **Private repo** (Cal.com's model today).

## Decision Outcome

Leaning towards: "2. AGPL-3.0 core + `ee/` + CLA", because it is the only option that is open source, keeps self-hosting free and stops a closed copy.

It does **not** ban a competing host. A rival may run the core and charge for it, as long as they offer their users the source of any version they changed. Only option 3 bans that. Open question 1 settles whether that is enough, and blocks acceptance.

Specifics that bind once accepted:

- **Core license.** `AGPL-3.0-only`, for everything outside `ee/`. `LICENSE` holds the plain AGPL text and `package.json` says `"license": "AGPL-3.0-only"`. The PR that adds `ee/` also adds `ee/LICENSE` and a note in `LICENSE` that `ee/` is separate.
- **What goes in `ee/`.** Only code that a self-hoster running one Household never needs. Billing (E3 in #200) is first. The Household data boundary (#202, E1) stays in the core, because every table and ownership check depends on it.
- **The core never needs `ee/`.** The core builds, passes its tests and runs with `ee/` deleted. `src/server/architecture.test.ts` gets a rule for it. PostHog proves the same thing by publishing `posthog-foss`, a copy with the paid code removed.
- **Outside code needs a CLA.** The CLA lets the owner license a contribution under both the AGPL and the commercial license. Without it, the owner is bound by the AGPL for that code too. Until a CLA is in place, `CONTRIBUTING.md` says outside code can't be merged. Issues are welcome.
- **Source link.** The app shows a "Source code" link, with its URL set by an env var. A fork that changes the code points it at its own repo, which is how it meets AGPL section 13.
- **Name and logo.** The license gives no right to them (AGPL section 7(e)). `docs/README.md` § License says so.
- **Old code.** The last MIT commit gets a tag, so it is clear where the change starts.
- **Rollout.** One PR changes `LICENSE`, `package.json`, `docs/README.md` § License and `CONTRIBUTING.md`, and adds the source link. It ships before any outside code is merged and before E3.

### Positive Consequences

- **White-labelling gets costly.** A rival who rebrands the app has changed it, so must offer that source to their users. A closed copy breaks the license.
- **Self-hosters lose nothing.** Running the core for your own Household stays free, private changes included, as long as the people using it can get the source.
- **The owner keeps every option.** With sole copyright plus a CLA, the owner can host with `ee/`, sell commercial licenses, or change license again.
- **Still open source.** AGPL-3.0 is OSI-approved.

### Negative Consequences

- **A rival can still host it.** The core will include Households, so a rival gets a multi-Household app and has to build only what is in `ee/`. That is less protection than Cal.com had with Teams and Organizations in its `ee/`.
- **The MIT copy stays out there.** Anyone can build a closed product from the last MIT commit. The gap grows only as new work lands under the AGPL.
- **Some people avoid AGPL and CLAs.** Some companies ban AGPL code, and some contributors won't sign a CLA. The effect should be small for a household app with no outside contributors.
- **The owner has to enforce it.** Nothing stops a hidden copy except noticing it and acting on it.
- **New packages need a license check.** A package whose license conflicts with AGPL-3.0 can't go in the core.

## Pros and Cons of the Options

| | 1. MIT + `ee/` | 2. AGPL + `ee/` + CLA | 3. FSL-1.1 | 4. Private |
| --- | --- | --- | --- | --- |
| Closed, rebranded copy allowed? | Yes | No | No, for 2 years per release | No |
| Competing host allowed? | Yes | Yes, if it shares its changes | No, for 2 years per release | No |
| Free to self-host? | Yes | Yes | Yes | No |
| Open source (OSI)? | Yes, outside `ee/` | Yes, outside `ee/` | No, "source available" | No |
| CLA needed? | No | Yes | Yes, to sell other terms | No |

### 1. MIT core + `ee/` (today)

- Good, because there is nothing to change, and MIT is the easiest license to adopt.
- Good, because anyone can contribute without a CLA.
- Bad, because all the protection rests on `ee/`, which is empty and will hold little more than billing.

### 2. AGPL-3.0 core + `ee/` + CLA — leaning towards

- Good, because it stops closed copies and stays open source.
- Good, because a rival who wants to keep changes secret has to buy a commercial license.
- Bad, because it doesn't stop an open rival from hosting the app and charging for it.
- Bad, because it needs a CLA before the first outside contribution.

### 3. FSL-1.1

- Good, because it bans exactly the worry: a commercial product that substitutes for this one or does much the same thing.
- Good, because it is one short license, and `ee/` becomes optional.
- Good, because running it for your own Household is allowed.
- Bad, because it isn't open source, so the README can't say it is, and some forkers and contributors will stay away.
- Bad, because each release becomes Apache-2.0 or MIT after 2 years.

### 4. Private repo

- Good, because nobody can copy new code.
- Bad, because it ends the self-host epic (#194).
- Bad, because the MIT code so far stays public anyway.

## Open Questions

1. **Is banning a competing host a must-have?** If yes, pick option 3. Owner's call. Blocks acceptance.
2. **What does a lawyer say?** Add to the legal spike [#204](https://github.com/samjmarshall/personal-finance/issues/204):
   - The CLA text.
   - The `ee/LICENSE` text, including the right for a paying customer to run `ee/` together with the AGPL core.
   - How much of this code copyright covers, given that AI tools wrote a lot of it. Options 2 and 3 both rely on copyright.
3. **What is the product called?** The app title is "Ledger" (`src/app/layout.tsx`). It is a plain finance word that a crypto wallet company also uses, so it is likely hard to protect. A trademark needs a name the owner can own.
4. **How does the core load `ee/` when it is there?** Settle in E3.
5. **Which parts of E2 and E4 go in `ee/`?** Sign-up for strangers and hosted bank sync look like `ee/` code. Invites and the members page don't: a self-hoster's own Household needs them. Settle after #201 and #202.

## Links

- Epic: [#200 Launch open sign-up with Households and paid plans](https://github.com/samjmarshall/personal-finance/issues/200)
- Related: [#194 Self-host path for forkers](https://github.com/samjmarshall/personal-finance/issues/194), [#202 Household tenancy model](https://github.com/samjmarshall/personal-finance/issues/202), [#204 Legal basics](https://github.com/samjmarshall/personal-finance/issues/204)
- Related: [adr033](adr033-every-domain-owns-a-lazy-module-worker-deps-in-worker-modules-no-nest.md) — the architecture test that would guard the `ee/` boundary
- PostHog: [LICENSE](https://github.com/PostHog/posthog/blob/master/LICENSE), [ee/LICENSE](https://github.com/PostHog/posthog/blob/master/ee/LICENSE), [posthog-foss](https://github.com/PostHog/posthog-foss)
- Cal.com: [LICENSE at v6.0.0](https://github.com/calcom/cal.diy/blob/v6.0.0/LICENSE), [ee/LICENSE at v6.0.0](https://github.com/calcom/cal.diy/blob/v6.0.0/packages/features/ee/LICENSE), [move to AGPL](https://cal.com/blog/changing-to-agplv3-and-introducing-enterprise-edition), [move to closed source](https://cal.com/blog/cal-com-goes-closed-source-why)
- License texts: [AGPL-3.0](https://www.gnu.org/licenses/agpl-3.0.html), [FSL](https://fsl.software/)
