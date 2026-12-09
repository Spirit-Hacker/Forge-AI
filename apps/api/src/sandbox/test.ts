import { sandboxClient } from "./sandbox-client.js";

async function main() {
  const projectId = "local-test-project";

  console.log("Checking sandbox health...");

  const healthy = await sandboxClient.health(projectId);

  console.log("Healthy:", healthy);

  if (!healthy) {
    throw new Error("Sandbox is unavailable");
  }

  console.log("Writing file...");

  await sandboxClient.writeFile(
    projectId,
    "src/App.tsx",
    Buffer.from("export default function App() { return <h1>Forge</h1>; }"),
  );

  console.log("Reading file...");

  const content = await sandboxClient.readFile(projectId, "src/App.tsx");

  console.log(content.toString("utf8"));

  console.log("Listing files...");

  const files = await sandboxClient.listFiles(projectId, "src");

  console.log(files);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
