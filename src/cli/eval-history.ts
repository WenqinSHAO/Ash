import {auditHistory, readProjects} from "../eval/history.ts";

const [root="projects",extra]=process.argv.slice(2);
if(extra || root.startsWith("-"))throw Error("Usage: npm run eval:history -- [PROJECT_OR_PARENT]");
console.log(JSON.stringify(auditHistory(readProjects(root)),null,2));
