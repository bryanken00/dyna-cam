import { useEffect } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Loader2, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";

import { useRemovePayout } from "../../../../services/requests/backoffice/payouts";
import { formatDate, formatPeso } from "../../../../utils/dynaCam";

// Mirrors removePayoutSchema
const schema = z.object({
  reason: z.string().trim().min(1, "Say why it's removed").max(255, "Keep it under 255 characters"),
});

/**
 * PLAN-015: remove a payout recorded by mistake. It stays in the history, marked removed
 * with the reason; the statement's paid amount is recounted.
 * Props: `{ open, onClose, onSuccess, statement, payout }`.
 */
const RemovePayoutDialog = ({ open, onClose, onSuccess, statement, payout }) => {
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { reason: "" } });
  const removeMutation = useRemovePayout();

  useEffect(() => {
    if (open) form.reset({ reason: "" });
  }, [open, form]);

  const onSubmit = async ({ reason }) => {
    try {
      await removeMutation.mutateAsync({
        payoutStatementId: statement.payoutStatementId,
        payoutPaymentId: payout.payoutPaymentId,
        reason,
      });
      onSuccess?.();
    } catch (error) {
      // the mutation's onError already showed a toast
      console.error("Remove payout:", error);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-115">
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} autoComplete="off" className="space-y-5">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Trash2 className="w-4.5 h-4.5" />
                Remove this payout
              </DialogTitle>
              <DialogDescription>
                {payout
                  ? `${formatPeso(payout.amount)} sent ${formatDate(payout.paidOn)} (${payout.method}). It stays in the history, marked removed, and comes off what's paid.`
                  : null}
              </DialogDescription>
            </DialogHeader>
            <FormField
              control={form.control}
              name="reason"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    Reason <span style={{ color: "var(--color-error)" }}>*</span>
                  </FormLabel>
                  <FormControl>
                    <Input placeholder="e.g., Typed the wrong amount" className="h-10" maxLength={255} autoFocus {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                Keep it
              </Button>
              <Button type="submit" variant="destructive" disabled={removeMutation.isPending}>
                {removeMutation.isPending ? <Loader2 className="animate-spin" /> : <Trash2 />}
                Remove payout
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
};

export default RemovePayoutDialog;
