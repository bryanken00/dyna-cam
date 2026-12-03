import { Copy, Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

/**
 * CR-056: a super admin's 10 one-time recovery codes, shown once (when the
 * authenticator is set up, or new ones are made) — with Copy and Download.
 */
const RecoveryCodes = ({ codes }) => {
  const text = codes.join("\n");

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Recovery codes copied");
    } catch {
      toast.error("Couldn't copy — select the codes and copy them yourself");
    }
  };

  const handleDownload = () => {
    const url = URL.createObjectURL(new Blob([`DGSports back office recovery codes\n\n${text}\n`], { type: "text/plain" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "dgsports-recovery-codes.txt";
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-3">
      <ul
        className="grid grid-cols-2 gap-x-6 gap-y-1.5 p-4 m-0 list-none"
        style={{
          background: "var(--color-surface-sunken)",
          border: "1px solid var(--color-line)",
          borderRadius: "var(--radius-card)",
          fontFamily: "var(--font-mono)",
          fontSize: 14,
          color: "var(--color-text-dark)",
        }}
      >
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Button type="button" variant="outline" size="sm" onClick={handleCopy}>
          <Copy className="w-4 h-4" />
          Copy
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={handleDownload}>
          <Download className="w-4 h-4" />
          Download
        </Button>
      </div>
      <p className="m-0" style={{ fontSize: 12.5, color: "var(--color-text-muted)" }}>
        Each code signs you in once if you lose your phone. Keep them somewhere safe — they won't be shown again.
      </p>
    </div>
  );
};

export default RecoveryCodes;
