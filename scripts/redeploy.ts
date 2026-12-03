#!/usr/bin/env bun

import { resolve } from "node:path";
import { parseEnv } from "node:util";

import { repositoryRoot, runCommand } from "./process";

const stackName = "huginn-backend";
const backupStackName = "huginn-backups";

export async function redeploy(): Promise<number> {
   const backupEnv = parseEnv(await Bun.file(resolve(repositoryRoot, "deploy/env/backup.env")).text());
   if (!backupEnv.RESTIC_REPOSITORY?.trim()) {
      console.error("Set RESTIC_REPOSITORY in deploy/env/backup.env to your B2 S3 repository URL.");
      return 1;
   }

   const removeStackExitCode = await runCommand(["docker", "stack", "rm", "--detach=false", stackName], { cwd: repositoryRoot });
   if (removeStackExitCode !== 0) return removeStackExitCode;

   await Bun.sleep(5000);

   await runCommand(["docker", "config", "rm", "caddy_config"], { cwd: repositoryRoot });
   const createConfigExitCode = await runCommand(["docker", "config", "create", "caddy_config", "Caddyfile"], { cwd: repositoryRoot });
   if (createConfigExitCode !== 0) return createConfigExitCode;

   const deployExitCode = await runCommand(
      ["docker", "stack", "deploy", "-c", "docker-stack.yaml", stackName, "--with-registry-auth", "--resolve-image", "never"],
      {
         cwd: repositoryRoot,
      },
   );
   if (deployExitCode !== 0) return deployExitCode;

   // Update backups in place so application stack removal never removes them.
   return await runCommand(
      ["docker", "stack", "deploy", "-c", "docker-stack.backup.yaml", backupStackName, "--with-registry-auth", "--resolve-image", "never"],
      { cwd: repositoryRoot },
   );
}

if (import.meta.main) {
   process.exitCode = await redeploy();
}
