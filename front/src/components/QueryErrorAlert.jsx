import { CircleAlert } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

import { queryErrorMessage } from "../utils/queryError";

/**
 * BUG-049: the error panel for a list or detail that didn't load — the message
 * above and, with `onRetry`, a Try again button. Props:
 * `{ error, title, fallback?, onRetry?, className? }`.
 */
const QueryErrorAlert = ({ error, title, fallback, onRetry, className }) => (
  <Alert variant="destructive" className={className}>
    <CircleAlert />
    <AlertTitle>{title}</AlertTitle>
    <AlertDescription>
      <p className="m-0">{queryErrorMessage(error, fallback)}</p>
      {onRetry ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-2"
          onClick={() => onRetry()}
        >
          Try again
        </Button>
      ) : null}
    </AlertDescription>
  </Alert>
);

export default QueryErrorAlert;
