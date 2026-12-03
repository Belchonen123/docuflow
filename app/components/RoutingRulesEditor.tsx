"use client";

import { Button } from "@/app/components/ui/Button";
import { Modal } from "@/app/components/ui/Modal";
import { describeRoutingRule, templateFieldKey } from "@/app/lib/routingRuleDescription";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { useMutation, useQuery } from "convex/react";
import { useCallback, useMemo, useState } from "react";

type TriggerOp = Doc<"routingRules">["trigger"]["operator"];
type ActionType = Doc<"routingRules">["action"]["type"];

const ALL_OPS: TriggerOp[] = [
  "equals",
  "not_equals",
  "greater_than",
  "less_than",
  "contains",
  "is_checked",
  "is_unchecked",
];

function opsForFieldType(type: string | undefined): TriggerOp[] {
  const t = (type ?? "text").toLowerCase();
  if (t === "checkbox") {
    return ["is_checked", "is_unchecked"];
  }
  if (t === "signature" || t === "initial" || t === "attachment" || t === "payment") {
    return ["equals", "not_equals"];
  }
  return ALL_OPS.filter((o) => o !== "is_checked" && o !== "is_unchecked");
}

function needsValue(op: TriggerOp): boolean {
  return op !== "is_checked" && op !== "is_unchecked";
}

type Props =
  | {
      variant: "template";
      templateId: Id<"templates">;
      roles: string[];
      fieldDefinitions: Array<{ role: string; label: string; type: string }>;
      disabled?: boolean;
    }
  | {
      variant: "document";
      documentId: Id<"documents">;
      recipients: Doc<"recipients">[];
      signatureFields: Doc<"signatureFields">[];
      disabled?: boolean;
    };

export function RoutingRulesEditor(props: Props) {
  const disabled = props.disabled ?? false;

  const templateRules = useQuery(
    api.routingEngine.listForTemplate,
    props.variant === "template" ? { templateId: props.templateId } : "skip",
  );
  const documentRules = useQuery(
    api.routingEngine.listForDocument,
    props.variant === "document" ? { documentId: props.documentId } : "skip",
  );

  const rules =
    props.variant === "template" ? templateRules : documentRules;

  const createRule = useMutation(api.routingEngine.createRule);
  const updateRule = useMutation(api.routingEngine.updateRule);
  const deleteRule = useMutation(api.routingEngine.deleteRule);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<Id<"routingRules"> | null>(null);

  const [name, setName] = useState("");
  const [fieldKey, setFieldKey] = useState("");
  const [operator, setOperator] = useState<TriggerOp>("equals");
  const [triggerValue, setTriggerValue] = useState("");
  const [actionType, setActionType] = useState<ActionType>("insert_recipient");
  const [recipientName, setRecipientName] = useState("");
  const [recipientEmail, setRecipientEmail] = useState("");
  const [recipientRole, setRecipientRole] = useState("");
  const [insertAfterRole, setInsertAfterRole] = useState("");
  const [targetRole, setTargetRole] = useState("");
  const [targetFieldKey, setTargetFieldKey] = useState("");
  const [enabled, setEnabled] = useState(true);

  const triggerFieldOptions = useMemo(() => {
    if (props.variant === "template") {
      return props.fieldDefinitions.map((f) => ({
        value: templateFieldKey(f.role, f.label),
        label: `${f.role}: ${f.label}`,
        type: f.type,
      }));
    }
    const recById = new Map(
      props.recipients.map((r) => [r._id, r] as const),
    );
    return props.signatureFields.map((f) => {
      const rec = f.recipientId ? recById.get(f.recipientId) : undefined;
      const bits = [
        rec?.name ?? "Signer",
        f.fieldLabel ?? f.type,
      ];
      return {
        value: String(f._id),
        label: bits.join(" — "),
        type: f.type,
      };
    });
  }, [props]);

  const selectedFieldType = useMemo(() => {
    const sel = triggerFieldOptions.find((o) => o.value === fieldKey);
    return sel?.type;
  }, [triggerFieldOptions, fieldKey]);

  const allowedOps = useMemo(
    () => opsForFieldType(selectedFieldType),
    [selectedFieldType],
  );

  const recipientAnchorOptions = useMemo(() => {
    if (props.variant === "template") {
      return props.roles.map((r) => ({
        value: r,
        label: `Role: ${r}`,
      }));
    }
    return [...props.recipients]
      .sort((a, b) => a.order - b.order)
      .map((r) => ({
        value:
          r.signingRole?.trim() ||
          String(r.order),
        label: `${r.name} (order ${r.order})`,
      }));
  }, [props]);

  const openNew = useCallback(() => {
    setEditingId(null);
    setName("");
    const first = triggerFieldOptions[0]?.value ?? "";
    setFieldKey(first);
    const fo = triggerFieldOptions[0]?.type;
    const ao = opsForFieldType(fo)[0] ?? "equals";
    setOperator(ao);
    setTriggerValue("");
    setActionType("insert_recipient");
    setRecipientName("");
    setRecipientEmail("");
    setRecipientRole("");
    setInsertAfterRole(recipientAnchorOptions[0]?.value ?? "");
    setTargetRole(recipientAnchorOptions[0]?.value ?? "");
    setTargetFieldKey(triggerFieldOptions[0]?.value ?? "");
    setEnabled(true);
    setModalOpen(true);
  }, [triggerFieldOptions, recipientAnchorOptions]);

  const openEdit = useCallback(
    (rule: Doc<"routingRules">) => {
      setEditingId(rule._id);
      setName(rule.name);
      setFieldKey(rule.trigger.fieldRoleOrId.trim());
      setOperator(rule.trigger.operator);
      setTriggerValue(rule.trigger.value ?? "");
      setActionType(rule.action.type);
      setRecipientName(rule.action.recipientName ?? "");
      setRecipientEmail(rule.action.recipientEmail ?? "");
      setRecipientRole(rule.action.recipientRole ?? "");
      setInsertAfterRole(rule.action.insertAfterRole ?? "");
      setTargetRole(rule.action.targetRole ?? "");
      setTargetFieldKey(rule.action.targetFieldKey ?? "");
      setEnabled(rule.enabled);
      setModalOpen(true);
    },
    [],
  );

  const save = async () => {
    const nm = name.trim();
    if (!nm) return;
    if (!fieldKey.trim()) return;

    const trigger = {
      fieldRoleOrId: fieldKey.trim(),
      operator,
      ...(needsValue(operator) && triggerValue.trim().length > 0
        ? { value: triggerValue.trim() }
        : {}),
    };

    let action: Doc<"routingRules">["action"];
    if (actionType === "insert_recipient") {
      action = {
        type: "insert_recipient",
        recipientName: recipientName.trim(),
        recipientEmail: recipientEmail.trim(),
        ...(recipientRole.trim() ? { recipientRole: recipientRole.trim() } : {}),
        ...(insertAfterRole.trim()
          ? { insertAfterRole: insertAfterRole.trim() }
          : {}),
      };
    } else if (actionType === "skip_recipient") {
      action = {
        type: "skip_recipient",
        ...(targetRole.trim() ? { targetRole: targetRole.trim() } : {}),
      };
    } else {
      action = {
        type: "require_field",
        ...(targetFieldKey.trim()
          ? { targetFieldKey: targetFieldKey.trim() }
          : {}),
      };
    }

    if (props.variant === "template") {
      if (editingId) {
        await updateRule({
          ruleId: editingId,
          name: nm,
          trigger,
          action,
          enabled,
        });
      } else {
        await createRule({
          templateId: props.templateId,
          name: nm,
          trigger,
          action,
          enabled,
        });
      }
    } else {
      if (editingId) {
        await updateRule({
          ruleId: editingId,
          name: nm,
          trigger,
          action,
          enabled,
        });
      } else {
        await createRule({
          documentId: props.documentId,
          name: nm,
          trigger,
          action,
          enabled,
        });
      }
    }
    setModalOpen(false);
  };

  const remove = async (id: Id<"routingRules">) => {
    if (!confirm("Delete this routing rule?")) return;
    await deleteRule({ ruleId: id });
  };

  const toggle = async (rule: Doc<"routingRules">) => {
    await updateRule({ ruleId: rule._id, enabled: !rule.enabled });
  };

  const describeCtx = useMemo(() => {
    if (props.variant === "template") {
      const map = new Map(
        props.fieldDefinitions.map((f) => [
          templateFieldKey(f.role, f.label),
          `${f.role}: ${f.label}`,
        ]),
      );
      return {
        labelForFieldKey: (k: string) => map.get(k.trim()),
        labelForRecipientRef: (ref: string | undefined) => {
          const s = ref?.trim();
          if (!s) return undefined;
          if (props.roles.includes(s)) return s;
          return s;
        },
      };
    }
    const recById = new Map(
      props.recipients.map((r) => [r._id, r] as const),
    );
    const fieldLabels = new Map(
      props.signatureFields.map((f) => {
        const rec = f.recipientId ? recById.get(f.recipientId) : undefined;
        const lab = [rec?.name, f.fieldLabel ?? f.type].filter(Boolean).join(" — ");
        return [String(f._id), lab] as const;
      }),
    );
    return {
      labelForFieldKey: (k: string) =>
        fieldLabels.get(k.trim()) ?? k,
      labelForRecipientRef: (ref: string | undefined) => {
        const s = ref?.trim();
        if (!s) return undefined;
        const byOrder = /^\d+$/.test(s)
          ? props.recipients.find((r) => r.order === parseInt(s, 10))
          : undefined;
        if (byOrder) return `${byOrder.name} (order ${byOrder.order})`;
        const byRole = props.recipients.find(
          (r) => r.signingRole?.trim().toLowerCase() === s.toLowerCase(),
        );
        if (byRole) return `${byRole.name} (${byRole.signingRole ?? "role"})`;
        const byName = props.recipients.find(
          (r) => r.name.trim().toLowerCase() === s.toLowerCase(),
        );
        return byName?.name ?? s;
      },
    };
  }, [props]);

  return (
    <section className="rounded-xl border border-neutral-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-neutral-900 dark:text-zinc-100">
            Routing rules
          </h3>
          <p className="mt-1 text-xs text-neutral-500 dark:text-zinc-500">
            Conditional actions when field values match (evaluated when a signer
            submits).
          </p>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={disabled}
          onClick={() => openNew()}
        >
          Add rule
        </Button>
      </div>

      {rules === undefined ? (
        <p className="mt-3 text-xs text-neutral-500">Loading…</p>
      ) : rules.length === 0 ? (
        <p className="mt-3 text-xs text-neutral-500">No routing rules yet.</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {rules.map((rule) => (
            <li
              key={rule._id}
              className="rounded-lg border border-neutral-100 bg-neutral-50/80 px-3 py-2 text-xs dark:border-zinc-800 dark:bg-zinc-900/80"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={rule.enabled}
                        disabled={disabled}
                        onChange={() => void toggle(rule)}
                        className="rounded border-neutral-300"
                      />
                      <span className="font-medium text-neutral-900 dark:text-zinc-100">
                        {rule.name}
                      </span>
                    </label>
                  </div>
                  <p className="mt-1 text-neutral-600 dark:text-zinc-400">
                    {describeRoutingRule(rule, describeCtx)}
                  </p>
                </div>
                <div className="flex shrink-0 gap-1">
                  <button
                    type="button"
                    disabled={disabled}
                    className="rounded px-2 py-1 text-[11px] font-medium text-blue-600 hover:underline disabled:opacity-50"
                    onClick={() => openEdit(rule)}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    disabled={disabled}
                    className="rounded px-2 py-1 text-[11px] font-medium text-red-600 hover:underline disabled:opacity-50"
                    onClick={() => void remove(rule._id)}
                  >
                    Delete
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        titleId="routing-rule-modal-title"
        panelClassName="max-h-[90vh] max-w-lg overflow-y-auto p-6"
      >
        <h2
          id="routing-rule-modal-title"
          className="text-lg font-semibold text-neutral-900 dark:text-zinc-100"
        >
          {editingId ? "Edit routing rule" : "New routing rule"}
        </h2>

        <div className="mt-4 space-y-3">
          <label className="block text-xs font-medium text-neutral-600 dark:text-zinc-400">
            Name
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full rounded border border-neutral-300 px-2 py-1.5 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
              placeholder="Legal review over $10k"
            />
          </label>

          <div className="grid gap-2 border-t border-neutral-100 pt-3 dark:border-zinc-800">
            <span className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
              Trigger
            </span>
            <label className="block text-xs font-medium text-neutral-600 dark:text-zinc-400">
              Field
              <select
                value={fieldKey}
                onChange={(e) => {
                  const v = e.target.value;
                  setFieldKey(v);
                  const t = triggerFieldOptions.find((x) => x.value === v)?.type;
                  const nextOps = opsForFieldType(t);
                  setOperator((op) =>
                    nextOps.includes(op) ? op : nextOps[0] ?? "equals",
                  );
                }}
                className="mt-1 w-full rounded border border-neutral-300 px-2 py-1.5 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
              >
                {triggerFieldOptions.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-medium text-neutral-600 dark:text-zinc-400">
              Operator
              <select
                value={operator}
                onChange={(e) =>
                  setOperator(e.target.value as TriggerOp)
                }
                className="mt-1 w-full rounded border border-neutral-300 px-2 py-1.5 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
              >
                {allowedOps.map((op) => (
                  <option key={op} value={op}>
                    {op.replace(/_/g, " ")}
                  </option>
                ))}
              </select>
            </label>
            {needsValue(operator) ? (
              <label className="block text-xs font-medium text-neutral-600 dark:text-zinc-400">
                Value
                <input
                  value={triggerValue}
                  onChange={(e) => setTriggerValue(e.target.value)}
                  className="mt-1 w-full rounded border border-neutral-300 px-2 py-1.5 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                />
              </label>
            ) : null}
          </div>

          <div className="grid gap-2 border-t border-neutral-100 pt-3 dark:border-zinc-800">
            <span className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
              Action
            </span>
            <div className="flex flex-col gap-2 text-sm">
              {(
                [
                  ["insert_recipient", "Insert recipient"],
                  ["skip_recipient", "Skip recipient"],
                  ["require_field", "Require field"],
                ] as const
              ).map(([val, lab]) => (
                <label key={val} className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="actionType"
                    checked={actionType === val}
                    onChange={() => setActionType(val)}
                  />
                  {lab}
                </label>
              ))}
            </div>

            {actionType === "insert_recipient" ? (
              <div className="grid gap-2">
                <label className="block text-xs font-medium text-neutral-600 dark:text-zinc-400">
                  Recipient name
                  <input
                    value={recipientName}
                    onChange={(e) => setRecipientName(e.target.value)}
                    className="mt-1 w-full rounded border border-neutral-300 px-2 py-1.5 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                  />
                </label>
                <label className="block text-xs font-medium text-neutral-600 dark:text-zinc-400">
                  Recipient email
                  <input
                    type="email"
                    value={recipientEmail}
                    onChange={(e) => setRecipientEmail(e.target.value)}
                    className="mt-1 w-full rounded border border-neutral-300 px-2 py-1.5 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                  />
                </label>
                <label className="block text-xs font-medium text-neutral-600 dark:text-zinc-400">
                  Signing role (optional)
                  <input
                    value={recipientRole}
                    onChange={(e) => setRecipientRole(e.target.value)}
                    className="mt-1 w-full rounded border border-neutral-300 px-2 py-1.5 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                  />
                </label>
                <label className="block text-xs font-medium text-neutral-600 dark:text-zinc-400">
                  Insert after (role name or order number)
                  <select
                    value={insertAfterRole}
                    onChange={(e) => setInsertAfterRole(e.target.value)}
                    className="mt-1 w-full rounded border border-neutral-300 px-2 py-1.5 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                  >
                    {recipientAnchorOptions.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            ) : null}

            {actionType === "skip_recipient" ? (
              <label className="block text-xs font-medium text-neutral-600 dark:text-zinc-400">
                Recipient to skip
                <select
                  value={targetRole}
                  onChange={(e) => setTargetRole(e.target.value)}
                  className="mt-1 w-full rounded border border-neutral-300 px-2 py-1.5 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                >
                  {recipientAnchorOptions.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            {actionType === "require_field" ? (
              <label className="block text-xs font-medium text-neutral-600 dark:text-zinc-400">
                Field to require
                <select
                  value={targetFieldKey}
                  onChange={(e) => setTargetFieldKey(e.target.value)}
                  className="mt-1 w-full rounded border border-neutral-300 px-2 py-1.5 text-sm dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                >
                  {triggerFieldOptions.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-neutral-700 dark:text-zinc-300">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
            />
            Enabled
          </label>
        </div>

        <div className="mt-6 flex justify-end gap-2">
          <Button
            type="button"
            variant="secondary"
            onClick={() => setModalOpen(false)}
          >
            Cancel
          </Button>
          <Button type="button" variant="primary" onClick={() => void save()}>
            Save
          </Button>
        </div>
      </Modal>
    </section>
  );
}
