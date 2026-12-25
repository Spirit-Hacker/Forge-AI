import { persistProjectFile } from "../services/project-file.service.js";
import { createViteReactTemplate } from "./templates/vite-react.template.js";

export interface ScaffoldProjectOptions {
  userId: string;
  projectId: string;
}

export async function scaffoldViteReactProject({
  userId,
  projectId,
}: ScaffoldProjectOptions) {
  const files = createViteReactTemplate({ projectId });

  const createdFiles: string[] = [];

  for (const [relativePath, content] of Object.entries(files)) {
    await persistProjectFile(
      userId,
      projectId,
      relativePath,
      Buffer.from(content, "utf8"),
    );

    createdFiles.push(relativePath);
  }

  console.log(
    `[scaffolder] Persisted ${createdFiles.length} files for project ${projectId}`,
  );

  return {
    projectId,
    files: createdFiles,
  };
}
