// A one-line tool preview (sidebar rows, the agent list): its leading mark drawn as an icon (lib/activity toolLineParts).
import { Icon } from "@cutex-desktop/ui-icons";
import { toolLineParts } from "../lib/activity";

export function ToolLineText({ text }: { text: string }) {
  const parts = toolLineParts(text);
  if (!parts.icon) return <>{text}</>;
  return (
    <>
      <Icon name={parts.icon} size="xs" inline className="mr-1" />
      {parts.text}
    </>
  );
}
