import {
  type ActionResponse,
  type AppDetail,
  type AppSourceInput,
  appSourceSchema,
} from "@aiodeploy/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Box, FolderUp, GitBranch } from "lucide-react";
import { useState } from "react";
import { api } from "@/lib/api";
import { IMAGE_SOURCE_TEMPLATES, issuesToErrors } from "@/lib/apps";
import { errorMessage, fieldErrors } from "@/lib/form-errors";
import { Button } from "../ui/button";
import { Callout } from "../ui/callout";
import { Checkbox, TextField } from "../ui/field";
import { useToast } from "../ui/toast";
import { type UploadedZip, ZipDropzone } from "./zip-dropzone";

type SourceType = AppSourceInput["type"];

export function SourceSettings({ app }: { app: AppDetail }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const source = app.source;
  const [type, setType] = useState<SourceType>(source.type);
  const [image, setImage] = useState(source.type === "image" ? source.image : "");
  const [url, setUrl] = useState(source.type === "git" ? source.url : "");
  const [branch, setBranch] = useState(source.type === "git" ? source.branch : "main");
  const [rootDir, setRootDir] = useState(source.type === "image" ? "" : source.rootDir);
  const [token, setToken] = useState("");
  const [clearToken, setClearToken] = useState(false);
  const [zip, setZip] = useState<UploadedZip | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const imageAllowed = IMAGE_SOURCE_TEMPLATES.includes(app.template);

  const save = useMutation({
    mutationFn: (input: AppSourceInput) =>
      api<ActionResponse>(`/apps/${app.id}/source`, { method: "PUT", body: input }),
    onSuccess: () => {
      setErrors({});
      setToken("");
      setClearToken(false);
      setZip(null);
      void queryClient.invalidateQueries({ queryKey: ["apps"] });
      toast.show({ tone: "ok", title: "Source saved", description: `${app.name} is redeploying.` });
    },
    onError: (error) => setErrors(fieldErrors(error)),
  });

  function body(): AppSourceInput {
    if (type === "image") {
      return { type, image: image.trim() };
    }
    if (type === "git") {
      const tokenValue = clearToken ? "" : token.trim() || undefined;
      return {
        type,
        url: url.trim(),
        branch: branch.trim() || "main",
        rootDir,
        ...(tokenValue !== undefined ? { token: tokenValue } : {}),
      };
    }
    return { type, rootDir, ...(zip ? { uploadId: zip.uploadId } : {}) };
  }

  function submit() {
    const input = body();
    const parsed = appSourceSchema.safeParse(input);
    if (!parsed.success) {
      setErrors(issuesToErrors(parsed.error.issues));
      return;
    }
    if (input.type === "zip" && !input.uploadId && source.type !== "zip") {
      setErrors({ uploadId: "Upload a ZIP file first" });
      return;
    }
    save.mutate(input);
  }

  const formError = save.isError ? errorMessage(save.error) : undefined;

  return (
    <>
      <fieldset className="seg self-start" aria-label="Source type">
        <button type="button" aria-pressed={type === "git"} onClick={() => setType("git")}>
          <GitBranch strokeWidth={1.7} />
          Git
        </button>
        <button type="button" aria-pressed={type === "zip"} onClick={() => setType("zip")}>
          <FolderUp strokeWidth={1.7} />
          ZIP
        </button>
        <button
          type="button"
          aria-pressed={type === "image"}
          disabled={!imageAllowed}
          onClick={() => setType("image")}
        >
          <Box strokeWidth={1.7} />
          Image
        </button>
      </fieldset>

      {type === "image" ? (
        <TextField
          label="Image"
          mono
          value={image}
          onChange={(event) => setImage(event.target.value)}
          error={errors.image}
          hint="Pulled again on every redeploy."
        />
      ) : null}

      {type === "git" ? (
        <>
          <TextField
            label="Repository"
            mono
            placeholder="https://github.com/you/my-app"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            error={errors.url}
          />
          <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-3">
            <TextField
              label="Branch"
              mono
              value={branch}
              onChange={(event) => setBranch(event.target.value)}
              error={errors.branch}
            />
            <TextField
              label="Root directory"
              mono
              placeholder="/"
              value={rootDir}
              onChange={(event) => setRootDir(event.target.value)}
              error={errors.rootDir}
            />
          </div>
          <TextField
            label="Access token"
            type="password"
            mono
            autoComplete="off"
            disabled={clearToken}
            placeholder={
              source.type === "git" && source.hasToken
                ? "Saved. Leave empty to keep it"
                : "Only for private repositories"
            }
            value={token}
            onChange={(event) => setToken(event.target.value)}
            error={errors.token}
          />
          {source.type === "git" && source.hasToken ? (
            <Checkbox
              label="Remove the saved token"
              checked={clearToken}
              onChange={setClearToken}
            />
          ) : null}
          <span className="faint" style={{ fontSize: 12.5 }}>
            Each deploy fetches the latest commit and resets <span className="mono">source/</span>,
            so edits made in the file manager are overwritten.
          </span>
        </>
      ) : null}

      {type === "zip" ? (
        <>
          <ZipDropzone value={zip} onChange={setZip} error={errors.uploadId} />
          <TextField
            label="Root directory"
            mono
            placeholder="/"
            value={rootDir}
            onChange={(event) => setRootDir(event.target.value)}
            error={errors.rootDir}
            hint={
              source.type === "zip"
                ? "Without a new ZIP, redeploys rebuild from the current files in source/."
                : undefined
            }
          />
        </>
      ) : null}

      {formError ? <Callout tone="err">{formError}</Callout> : null}
      <div className="flex justify-end">
        <Button
          variant="pri"
          onClick={submit}
          disabled={save.isPending || app.status === "deploying"}
        >
          {save.isPending ? "Saving…" : "Save source & deploy"}
        </Button>
      </div>
    </>
  );
}
