import assert from "assert";
import fs from "fs";
import { createRequire } from "node:module";
import semver from "semver";

import { traverseNodes } from "../../../src/traverse";
import { parseForESLint } from "../../../src";
import {
  buildTypes,
  getBasicParserOptions,
  listupFixtures,
  nodeReplacer,
  scopeToJSON,
} from "./test-utils";
import type { AstroProgram } from "../../../src/ast";
import type { TSESTree } from "@typescript-eslint/types";

const require = createRequire(import.meta.url);

function parse(
  code: string,
  filePath: string,
  transformOption?: (options: any) => any,
) {
  const option = {
    ...getBasicParserOptions(filePath),
    filePath,
  };
  return parseForESLint(code, transformOption?.(option) ?? option);
}

describe("Check for AST.", () => {
  for (const parser of ["espree", "@typescript-eslint/parser"]) {
    it(`preserves literal > in text with ${parser}`, () => {
      const code = "<p>Settings > General{a > b}>a -> b &amp; c></p>";
      const { ast } = parseForESLint(code, { parser });
      const fragment = ast.body[0];
      assert.ok(fragment.type === "AstroFragment");
      const element = fragment.children[0];
      assert.ok(element.type === "JSXElement");
      const [label, expression, arrow] = element.children;
      assert.ok(label.type === "JSXText" && arrow.type === "JSXText");
      assert.strictEqual(label.value, "Settings > General");
      assert.strictEqual(expression.type, "JSXExpressionContainer");
      assert.strictEqual(code.slice(...expression.range), "{a > b}");
      assert.strictEqual(arrow.raw, ">a -> b &amp; c>");
      assert.strictEqual(arrow.value, ">a -> b & c>");
      checkTokens(ast, code);
    });

    it(`preserves a lone > after raw text with ${parser}`, () => {
      const code = "<div is:raw>a > b</div>>";
      const { ast } = parseForESLint(code, { parser });
      const fragment = ast.body[0];
      assert.ok(fragment.type === "AstroFragment");
      const [element, text] = fragment.children;
      assert.ok(element.type === "JSXElement");
      assert.strictEqual(element.children[0].type, "AstroRawText");
      assert.ok(text.type === "JSXText");
      assert.strictEqual(text.raw, ">");
      assert.deepStrictEqual(text.range, [code.length - 1, code.length]);
      checkTokens(ast, code);
    });
  }

  for (const {
    input,
    inputFileName,
    outputFileName,
    scopeFileName,
    meetRequirements,
  } of listupFixtures()) {
    if (!inputFileName.endsWith(".astro")) {
      continue;
    }
    describe(inputFileName, () => {
      let result: any;

      it("most to generate the expected AST.", () => {
        result = parse(input, inputFileName);
        const astJson = JSON.stringify(result.ast, nodeReplacer, 2);
        const output = fs.readFileSync(outputFileName, "utf8");
        assert.strictEqual(astJson, output);
      });
      if (meetRequirements("scope"))
        it("most to generate the expected scope.", () => {
          if (!result.scopeManager) {
            return;
          }
          let json: any = scopeToJSON(result.scopeManager);
          let output: any = fs.readFileSync(scopeFileName, "utf8");

          if (
            result.services?.program // use ts parser
          ) {
            const pkg = require("@typescript-eslint/parser/package.json");
            if (!semver.satisfies(pkg.version, "^5.6.0")) {
              // adjust global scope
              json = JSON.parse(json);
              output = JSON.parse(output);
              json.variables = output.variables;
            }
          }

          assert.deepStrictEqual(json, output);
        });

      it("location must be correct.", () => {
        // check tokens
        checkTokens(result.ast, input);

        checkLoc(result.ast, inputFileName, input);
      });

      it("even if Win, it must be correct.", () => {
        const inputForWin = input.replace(/\n/g, "\r\n");
        // check
        const astForWin = parse(inputForWin, inputFileName).ast;
        // check tokens
        checkTokens(astForWin, inputForWin);
      });
    });
  }
});

describe("Check for Types.", () => {
  for (const {
    input,
    inputFileName,
    typeFileName,
    meetRequirements,
  } of listupFixtures()) {
    if (!typeFileName) continue;
    if (!inputFileName.endsWith(".astro")) {
      continue;
    }
    if (!meetRequirements("test")) continue;
    describe(inputFileName, () => {
      it("types must be correct.", () => {
        const result = parse(input, inputFileName);
        const expected = fs.readFileSync(typeFileName, "utf8");
        const actual = buildTypes(input, result);

        assert.strictEqual(actual, expected);
      });
      it("types must be correct when use projectService.", () => {
        const result = parse(input, inputFileName, (option) => {
          return {
            ...option,
            project: undefined,
            projectService: true,
          };
        });
        const expected = fs.readFileSync(typeFileName, "utf8");
        const actual = buildTypes(input, result);

        assert.strictEqual(actual, expected);
      });
    });
  }
});

function checkTokens(ast: AstroProgram, input: string) {
  const allTokens = [...ast.tokens, ...ast.comments].sort(
    (a, b) => a.range[0] - b.range[0],
  );
  // check loc
  for (const token of allTokens) {
    const value = getText(token);

    assert.strictEqual(
      value.replace(/\r\n/g, "\n"),
      input.slice(...token.range).replace(/\r\n/g, "\n"),
    );
  }
  assert.strictEqual(
    input
      .replace(/\s/gu, "")
      .split(/(.{0,20})/)
      .filter((s) => s)
      .join("\n"),
    allTokens
      .map(getText)
      .join("")
      .replace(/\s/gu, "")
      .split(/(.{0,20})/)
      .filter((s) => s)
      .join("\n"),
  );

  function getText(token: TSESTree.Token) {
    return token.type === "Block"
      ? `/*${token.value}*/`
      : token.type === "Line"
        ? `//${token.value}`
        : token.value;
  }
}

function checkLoc(ast: AstroProgram, fileName: string, _code: string) {
  for (const token of ast.tokens) {
    assert.ok(
      token.range[0] < token.range[1],
      `No range on "${token.type} line:${token.loc.start.line} col:${token.loc.start.column}" in ${fileName}`,
    );
  }
  for (const token of ast.comments) {
    assert.ok(
      token.range[0] < token.range[1],
      `No range on "${token.type} line:${token.loc.start.line} col:${token.loc.start.column}" in ${fileName}`,
    );
  }
  traverseNodes(ast, {
    enterNode(node, parent) {
      if (node.type !== "Program" || node.body.length)
        assert.ok(
          node.range[0] < node.range[1],
          `No range on "${node.type} line:${node.loc.start.line} col:${node.loc.start.column}" in ${fileName}`,
        );

      if (parent) {
        assert.ok(
          parent.range[0] <= node.range[0],
          `overlap range[0] on "${parent.type} line:${parent.loc.start.line} col:${parent.loc.start.column}" > "${node.type} line:${node.loc.start.line} col:${node.loc.start.column}" in ${fileName}`,
        );
        assert.ok(
          node.range[1] <= parent.range[1],
          `overlap range[1] on "${parent.type} line:${parent.loc.end.line} col:${parent.loc.end.column}" > "${node.type} line:${node.loc.end.line} col:${node.loc.end.column}" in ${fileName}`,
        );

        assert.ok(
          parent.loc.start.line <= node.loc.start.line,
          `overlap loc.start.line on "${parent.type} line:${parent.loc.start.line} col:${parent.loc.start.column}" > "${node.type} line:${node.loc.start.line} col:${node.loc.start.column}" in ${fileName}`,
        );
        if (parent.loc.start.line === node.loc.start.line) {
          assert.ok(
            parent.loc.start.column <= node.loc.start.column,
            `overlap loc.start.column on "${parent.type} line:${parent.loc.start.line} col:${parent.loc.start.column}" > "${node.type} line:${node.loc.start.line} col:${node.loc.start.column}" in ${fileName}`,
          );
        }

        assert.ok(
          node.loc.end.line <= parent.loc.end.line,
          `overlap loc.end.line on "${parent.type} line:${parent.loc.end.line} col:${parent.loc.end.column}" > "${node.type} line:${node.loc.end.line} col:${node.loc.end.column}" in ${fileName}`,
        );
        if (parent.loc.end.line === node.loc.end.line) {
          assert.ok(
            node.loc.end.column <= parent.loc.end.column,
            `overlap loc.end.column on "${parent.type} line:${parent.loc.end.line} col:${parent.loc.end.column}" > "${node.type} line:${node.loc.end.line} col:${node.loc.end.column}" in ${fileName}`,
          );
        }
      }
    },
    leaveNode() {
      // noop
    },
  });
}
