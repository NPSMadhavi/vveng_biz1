import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAssistantName } from "@/contexts/ai-assistant-context";

export default function VedaPreviewDraft() {
  const assistantName = useAssistantName();
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-4 md:p-6">
      <Card>
        <CardHeader>
          <CardTitle>{assistantName} preview</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          No preview yet. Ask {assistantName} to draft a page, then say apply.
        </CardContent>
      </Card>
    </div>
  );
}
