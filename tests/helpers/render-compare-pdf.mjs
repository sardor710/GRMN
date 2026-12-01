// Renders a compare PDF outside the react-server condition (react-pdf's reconciler needs the client React build,
// exactly as in production where it is a server-external package). Input on stdin: JSON
// { model, labels, images: (base64 | null)[] }; output on stdout: the PDF as base64.
import { renderComparePdf } from "../../src/lib/compare/pdf/render.ts";

let input = "";
for await (const chunk of process.stdin) input += chunk;
const { model, labels, images } = JSON.parse(input);
const bytes = await renderComparePdf(model, labels, images.map((b64) => (b64 ? Buffer.from(b64, "base64") : null)));
process.stdout.write(bytes.toString("base64"));
