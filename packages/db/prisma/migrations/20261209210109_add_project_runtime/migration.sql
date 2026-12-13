-- CreateEnum
CREATE TYPE "RuntimeProvider" AS ENUM ('DOCKER', 'KUBERNETES');

-- CreateEnum
CREATE TYPE "ProjectRuntimeStatus" AS ENUM ('CREATING', 'POD_READY', 'RESTORING', 'READY', 'STOPPING', 'STOPPED', 'FAILED');

-- CreateTable
CREATE TABLE "ProjectRuntime" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "provider" "RuntimeProvider" NOT NULL,
    "status" "ProjectRuntimeStatus" NOT NULL DEFAULT 'CREATING',
    "namespace" TEXT,
    "podName" TEXT,
    "podUid" TEXT,
    "runtimeContainerName" TEXT,
    "sandboxAgentContainerName" TEXT,
    "sandboxAgentServiceName" TEXT,
    "runtimeClassName" TEXT,
    "generation" INTEGER NOT NULL DEFAULT 1,
    "nodeName" TEXT,
    "lastError" TEXT,
    "startedAt" TIMESTAMP(3),
    "podReadyAt" TIMESTAMP(3),
    "readyAt" TIMESTAMP(3),
    "stoppedAt" TIMESTAMP(3),
    "lastHeartbeatAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProjectRuntime_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProjectRuntime_projectId_key" ON "ProjectRuntime"("projectId");

-- CreateIndex
CREATE INDEX "ProjectRuntime_status_idx" ON "ProjectRuntime"("status");

-- CreateIndex
CREATE INDEX "ProjectRuntime_provider_status_idx" ON "ProjectRuntime"("provider", "status");

-- CreateIndex
CREATE INDEX "ProjectRuntime_namespace_podName_idx" ON "ProjectRuntime"("namespace", "podName");

-- AddForeignKey
ALTER TABLE "ProjectRuntime" ADD CONSTRAINT "ProjectRuntime_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
