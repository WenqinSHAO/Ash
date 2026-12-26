import { evaluateProject } from "../eval/project.ts";

const [root, flag, extra] = process.argv.slice(2);
if (!root || root.startsWith("--") || (flag && flag !== "--history") || extra) {
  throw new Error("Usage: npm run eval:project -- PROJECT_DIRECTORY [--history]");
}
const report = evaluateProject(root,flag === "--history");
console.log(JSON.stringify(report,null,2));
if (report.simulation && report.simulation.sameDeltaCounts !== true) process.exitCode = 1;
