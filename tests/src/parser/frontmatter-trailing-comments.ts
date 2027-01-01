import assert from "assert";
import { parseForESLint } from "../../../src";
import { getBasicParserOptions } from "./test-utils";

function parse(code: string) {
  return parseForESLint(code, {
    ...getBasicParserOptions(
      "tests/fixtures/integrations/simple-import-sort/simple-import-sort-output.astro",
    ),
    filePath:
      "tests/fixtures/integrations/simple-import-sort/simple-import-sort-output.astro",
    comment: true,
    tokens: true,
    range: true,
    loc: true,
  });
}

function statementTexts(code: string): string[] {
  const result = parse(code);
  return result.ast.body
    .filter((st) => st.type !== "AstroFragment")
    .map((st) => code.slice(st.range[0], st.range[1]));
}

describe("Frontmatter trailing comments.", () => {
  it("ends a semicolonless import before following line comments", () => {
    const code = `---
import a from "a"
// comment
---
<div></div>
`;
    assert.deepStrictEqual(statementTexts(code), ['import a from "a"']);
    const statement = parse(code).ast.body[0];
    assert.deepStrictEqual(statement.loc.end, { line: 2, column: 17 });
  });

  it("ends a semicolonless declaration before following comments", () => {
    const code = `---
const x = 1
// c
---
`;
    assert.deepStrictEqual(statementTexts(code), ["const x = 1"]);
  });

  it("ends a semicolonless statement before block and line comments", () => {
    const code = `---
foo()
/* block */
// line
---
`;
    assert.deepStrictEqual(statementTexts(code), ["foo()"]);
  });

  it("ends a semicolonless re-export before following comments", () => {
    const code = `---
import a from "a"
export { a }
// c
---
`;
    assert.deepStrictEqual(statementTexts(code), [
      'import a from "a"',
      "export { a }",
    ]);
  });

  it("keeps the range of a statement that already ends with a semicolon", () => {
    const code = `---
import a from "a";
// comment
---
`;
    assert.deepStrictEqual(statementTexts(code), ['import a from "a";']);
  });

  it("keeps an inline comment outside a semicolonless statement", () => {
    const code = `---
import a from "a" // inline
---
`;
    assert.deepStrictEqual(statementTexts(code), ['import a from "a"']);
  });

  it("does not trim a comment that is inside the statement", () => {
    const code = `---
const x = /* c */ 1
// after
---
`;
    assert.deepStrictEqual(statementTexts(code), ["const x = /* c */ 1"]);
  });

  it("handles CRLF frontmatter", () => {
    const code = `---
import a from "a"
// comment
---
`;
    assert.deepStrictEqual(statementTexts(code), ['import a from "a"']);
  });

  it("leaves a semicolonless statement unchanged when no comment follows", () => {
    const code = `---
import a from "a"
---
`;
    assert.deepStrictEqual(statementTexts(code), ['import a from "a"']);
  });
});
