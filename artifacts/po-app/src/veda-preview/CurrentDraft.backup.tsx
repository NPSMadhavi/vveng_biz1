import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default function VedaPreviewDraft() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-4 md:p-6">
      <Card>
        <CardHeader>
          <CardTitle>Veda preview</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          No preview yet. Ask Veda to draft a page, then say apply.
        </CardContent>
      </Card>
    </div>
  );
}
