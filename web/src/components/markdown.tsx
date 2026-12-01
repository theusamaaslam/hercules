"use client";

import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

// Tailwind-styled element overrides (no typography plugin in this project, so we
// style each element). `node` is stripped — it's not a valid DOM attribute.
// Type comes from the token scale only: an answer body is text-body, its
// headings are one step up, and code/ids/timings are text-evidence.
const components: Components = {
  h1: ({ node, ...p }) => <div className="mt-3 text-h4 font-semibold text-text-1" {...p} />,
  h2: ({ node, ...p }) => <div className="mt-3 text-h4 font-semibold text-text-1" {...p} />,
  h3: ({ node, ...p }) => <div className="mt-2 text-body font-semibold text-text-1" {...p} />,
  h4: ({ node, ...p }) => <div className="mt-2 text-body font-semibold text-text-1" {...p} />,
  p: ({ node, ...p }) => <p className="text-body text-text-1" {...p} />,
  ul: ({ node, ...p }) => <ul className="my-1 list-disc space-y-0.5 pl-5 text-body" {...p} />,
  ol: ({ node, ...p }) => <ol className="my-1 list-decimal space-y-0.5 pl-5 text-body" {...p} />,
  strong: ({ node, ...p }) => <strong className="font-semibold text-text-1" {...p} />,
  a: ({ node, ...p }) => (
    <a className="text-link underline underline-offset-2" target="_blank" rel="noreferrer" {...p} />
  ),
  hr: () => <hr className="my-3 border-line-hairline" />,
  blockquote: ({ node, ...p }) => (
    <blockquote className="my-1 border-l-2 border-line-hairline pl-2.5 text-body text-text-2" {...p} />
  ),
  pre: ({ node, ...p }) => (
    <pre className="my-1.5 overflow-auto rounded-sm border border-line-hairline bg-well p-2.5 text-evidence text-text-1" {...p} />
  ),
  code: ({ node, className, children, ...rest }) => {
    const block = /language-/.test(className || "");
    return block ? (
      <code className={"text-evidence " + (className || "")} {...rest}>
        {children}
      </code>
    ) : (
      <code className="break-all rounded-sm bg-well px-1 py-0.5 text-evidence text-text-1" {...rest}>
        {children}
      </code>
    );
  },
  table: ({ node, ...p }) => (
    <div className="my-1.5 overflow-x-auto">
      <table className="w-full border-collapse text-small" {...p} />
    </div>
  ),
  th: ({ node, ...p }) => (
    <th className="border border-line-hairline bg-well px-2 py-1 text-left font-medium text-text-2" {...p} />
  ),
  td: ({ node, ...p }) => <td className="border border-line-hairline px-2 py-1 align-top text-text-1" {...p} />,
};

// Markdown is the answer voice's body renderer: full-width reading column at
// text-body, no bubble chrome of its own.
export function Markdown({ text }: { text: string }) {
  return (
    <div className="min-w-0 space-y-1.5 text-body [&>*:first-child]:mt-0">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  );
}
