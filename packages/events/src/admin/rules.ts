import { isRuleKey, ruleValueOk } from '@pos/domain';
import { z } from 'zod';

// 23 v0.2 §3: the page "Rules" of the owner app. `value` is checked by the key's own range (rules.ts, @pos/domain).

export const RULES_CHANGES_MAX = 500;

const RuleChangeBody = z
  .object({
    key: z.string(),
    category_id: z.string().min(1).nullable(),
    item_id: z.string().min(1).nullable(),
    /** null = back to what it gets without this row */
    value: z.union([z.number(), z.string()]).nullable(),
  })
  .strict()
  .superRefine((c, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (!isRuleKey(c.key)) return issue('key', 'unknown setting');
    if (c.category_id !== null && c.item_id !== null) issue('item_id', 'a category or a dish, not both');
    if (c.value !== null && !ruleValueOk(c.key, c.value)) issue('value', 'not allowed for this setting');
  });

export const PutRulesBody = z
  .object({
    /** null = all branches */
    branch_id: z.string().min(1).nullable(),
    expected_version: z.string(),
    changes: z.array(RuleChangeBody).max(RULES_CHANGES_MAX),
  })
  .strict()
  .superRefine((b, ctx) => {
    const seen = new Set<string>();
    b.changes.forEach((c, i) => {
      const id = JSON.stringify([c.key, c.category_id, c.item_id]);
      if (seen.has(id)) ctx.addIssue({ code: 'custom', path: ['changes', i], message: 'named twice' });
      seen.add(id);
    });
  });
export type PutRulesRequest = z.infer<typeof PutRulesBody>;

export const RulesQuery = z.object({ branch_id: z.string().min(1).optional() }).strict();
export const RulesResponse = z.object({
  data: z.object({
    version: z.string(),
    rows: z.array(z.object({ key: z.string(), branch_id: z.string().nullable(), category_id: z.string().nullable(), item_id: z.string().nullable(), value: z.unknown() })),
    /** E-7: the branches of this view whose hub does not know these settings yet */
    old_hubs: z.array(z.string()),
  }),
});
export type RulesData = z.infer<typeof RulesResponse>['data'];
export const PutRulesResponse = z.object({ data: z.object({ version: z.string() }) });
