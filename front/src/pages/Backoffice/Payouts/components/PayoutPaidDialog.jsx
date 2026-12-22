import { useEffect } from "react";
import dayjs from "dayjs";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Banknote, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";

import { useRecordPayout } from "../../../../services/requests/backoffice/payouts";
import { decodeHTML } from "../../../../utils/decode-html";
import { formatPeso } from "../../../../utils/dynaCam";

const MONEY = /^\d{1,10}(\.\d{1,2})?$/;

/** Mirrors recordPayoutSchema; the amount can be less than the balance, never more. */
const schemaFor = (balance) =>
  z.object({
    amount: z
      .string()
      .trim()
      .refine((v) => MONEY.test(v.replace(/,/g, "")), "Enter an amount, e.g. 1500 or 1500.50")
      .refine((v) => Number(v.replace(/,/g, "")) > 0, "Enter more than ₱0")
      .refine((v) => Number(v.replace(/,/g, "")) <= balance + 1e-9, `At most the balance, ${formatPeso(balance)}`),
    paidOn: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick the date it was sent"),
    method: z.string().trim().min(1, "Say how it was paid").max(40),
    reference: z.string().trim().max(100),
    note: z.string().trim().max(255),
  });

const req = <span style={{ color: "var(--color-error)" }}>*</span>;

/**
 * PLAN-015: Paid — record a transfer DGSports sent to the company for a statement. The
 * amount starts at the balance and can be lowered (the statement becomes Partly paid).
 * Props: `{ open, onClose, onSuccess, statement }`.
 */
const PayoutPaidDialog = ({ open, onClose, onSuccess, statement }) => {
  const balance = Number(statement?.balance || 0);
  const form = useForm({
    resolver: zodResolver(schemaFor(balance)),
    defaultValues: { amount: "", paidOn: "", method: "Bank transfer", reference: "", note: "" },
  });
  const recordMutation = useRecordPayout();

  useEffect(() => {
    if (open) {
      form.reset({
        amount: balance ? balance.toFixed(2) : "",
        paidOn: dayjs().format("YYYY-MM-DD"),
        method: "Bank transfer",
        reference: "",
        note: "",
      });
    }
  }, [open, balance, form]);

  const onSubmit = async (values) => {
    try {
      const response = await recordMutation.mutateAsync({
        payoutStatementId: statement.payoutStatementId,
        data: {
          amount: Number(values.amount.replace(/,/g, "")),
          paidOn: values.paidOn,
          method: values.method,
          reference: values.reference || null,
          note: values.note || null,
        },
      });
      onSuccess?.(response);
    } catch (error) {
      // the mutation's onError already showed a toast
      console.error("Record payout:", error);
    }
  };

  const field = (name, label, { required, placeholder, type = "text", description, inputMode } = {}) => (
    <FormField
      control={form.control}
      name={name}
      render={({ field: f }) => (
        <FormItem>
          <FormLabel>
            {label} {required && req}
          </FormLabel>
          <FormControl>
            <Input type={type} inputMode={inputMode} placeholder={placeholder} className="h-10" {...f} />
          </FormControl>
          {description && <FormDescription>{description}</FormDescription>}
          <FormMessage />
        </FormItem>
      )}
    />
  );

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-120">
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} autoComplete="off" className="space-y-5">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Banknote className="w-5 h-5" />
                Record a payout
              </DialogTitle>
              <DialogDescription>
                {statement
                  ? `${decodeHTML(statement.company?.name)} · ${dayjs(`${statement.month}-01`).format("MMMM YYYY")}. Balance ${formatPeso(balance)}. Record what you sent — less than the balance is fine.`
                  : null}
              </DialogDescription>
            </DialogHeader>

            <div className="grid items-start gap-4 sm:grid-cols-2">
              {field("amount", "Amount sent (₱)", {
                required: true,
                inputMode: "decimal",
                description: "Starts at the full balance",
              })}
              {field("paidOn", "Date sent", { required: true, type: "date" })}
              {field("method", "How", { required: true, placeholder: "Bank transfer, GCash…" })}
              {field("reference", "Reference", { placeholder: "e.g., BPI 8812" })}
              <div className="sm:col-span-2">{field("note", "Note", { placeholder: "Optional" })}</div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={recordMutation.isPending}>
                {recordMutation.isPending ? <Loader2 className="animate-spin" /> : <Banknote />}
                Record payout
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
};

export default PayoutPaidDialog;
