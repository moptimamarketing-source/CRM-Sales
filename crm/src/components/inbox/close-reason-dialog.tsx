"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  CLOSE_REASONS,
  CLOSE_REASON_MAX,
  closeReasonValue,
  type CloseReason,
} from "@/lib/inbox/sales-inbox";
import { cn } from "@/lib/utils";

interface CloseReasonDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called with the stored reason (preset key, free text, or null). */
  onConfirm: (closeReason: string | null) => void;
}

/**
 * Asks why a chat is being closed (respond.io's closing note). The
 * reason is optional — "Tutup tanpa sebab" still closes — so closing a
 * chat never takes more than one extra click.
 */
export function CloseReasonDialog({
  open,
  onOpenChange,
  onConfirm,
}: CloseReasonDialogProps) {
  const t = useTranslations("Inbox.closeReason");
  const [reason, setReason] = useState<CloseReason | null>(null);
  const [other, setOther] = useState("");

  const reset = () => {
    setReason(null);
    setOther("");
  };

  const finish = (value: string | null) => {
    onConfirm(value);
    reset();
    onOpenChange(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
        </DialogHeader>

        <div role="radiogroup" aria-label={t("title")} className="grid grid-cols-2 gap-2">
          {CLOSE_REASONS.map((r) => (
            <button
              key={r}
              type="button"
              role="radio"
              aria-checked={reason === r}
              onClick={() => setReason(r)}
              className={cn(
                "rounded-lg border px-3 py-2 text-left text-sm transition-colors",
                reason === r
                  ? "border-primary bg-primary-soft text-primary-readable"
                  : "border-border text-foreground hover:bg-muted",
              )}
            >
              {t(r)}
            </button>
          ))}
        </div>

        {reason === "other" && (
          <Textarea
            value={other}
            onChange={(e) => setOther(e.target.value)}
            placeholder={t("otherPlaceholder")}
            maxLength={CLOSE_REASON_MAX}
            rows={2}
            className="bg-muted"
          />
        )}

        <DialogFooter>
          <Button variant="ghost" onClick={() => finish(null)}>
            {t("skip")}
          </Button>
          <Button
            disabled={!reason || (reason === "other" && !other.trim())}
            onClick={() => reason && finish(closeReasonValue(reason, other))}
          >
            {t("confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
