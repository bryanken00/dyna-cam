import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

import { NOT_SAID, SKILL_LEVELS } from "../utils/venueFacts";

/** A skill level picker with "Any" (NOT_SAID) first — for a session's lowest / highest level. */
const LevelSelect = ({ value, onChange, label }) => (
  <Select value={value} onValueChange={onChange}>
    <SelectTrigger className="h-11 w-full" aria-label={label}>
      <SelectValue />
    </SelectTrigger>
    <SelectContent>
      <SelectItem value={NOT_SAID}>Any</SelectItem>
      {SKILL_LEVELS.map((l) => (
        <SelectItem key={l} value={l}>
          {l}
        </SelectItem>
      ))}
    </SelectContent>
  </Select>
);

export default LevelSelect;
