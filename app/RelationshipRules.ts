type FormulaToken =
  | { type: "number"; value: number }
  | { type: "variable"; value: "i" | "n" | "r" }
  | { type: "operator"; value: "+" | "-" | "*" | "/" | "%" | "neg" }
  | { type: "left" }
  | { type: "right" };

type OutputToken = Exclude<FormulaToken, { type: "left" } | { type: "right" }>;

const PRECEDENCE = { "+": 1, "-": 1, "*": 2, "/": 2, "%": 2, neg: 3 };

export function compileIndexFormula(source: string) {
  return buildIndexFormula(source, false);
}

export function validateIndexFormula(source: string) {
  const formula = buildIndexFormula(source, true);
  formula(3, 100, 71);
}

function buildIndexFormula(source: string, strict: boolean) {
  const output = toPostfix(tokenize(source));
  const stack = new Float64Array(Math.max(1, output.length));

  return (index: number, count: number, randomIndex: number) => {
    let top = 0;
    for (const token of output) {
      if (token.type === "number") {
        stack[top++] = token.value;
      } else if (token.type === "variable") {
        stack[top++] = token.value === "i" ? index : token.value === "n" ? count : randomIndex;
      } else if (token.value === "neg") {
        if (top < 1) throw new Error("A value is missing after the minus sign.");
        stack[top - 1] = -stack[top - 1];
      } else {
        if (top < 2) throw new Error("The formula is missing a value.");
        const right = stack[--top];
        const left = stack[top - 1];
        stack[top - 1] = applyOperator(token.value, left, right);
      }
    }

    if (top !== 1) {
      throw new Error("The formula must produce one finite number.");
    }
    if (!Number.isFinite(stack[0])) {
      if (strict) throw new Error("The formula must produce one finite number.");
      return 0;
    }
    const wrapped = Math.floor(stack[0]) % count;
    return wrapped < 0 ? wrapped + count : wrapped;
  };
}

function tokenize(source: string): FormulaToken[] {
  const tokens: FormulaToken[] = [];
  let cursor = 0;
  let expectsValue = true;

  while (cursor < source.length) {
    if (/\s/.test(source[cursor])) {
      cursor += 1;
      continue;
    }

    const number = /\d+(?:\.\d+)?/y;
    number.lastIndex = cursor;
    const numberMatch = number.exec(source);
    if (numberMatch) {
      tokens.push({ type: "number", value: Number(numberMatch[0]) });
      cursor = number.lastIndex;
      expectsValue = false;
      continue;
    }

    const character = source[cursor];
    if (character === "i" || character === "n" || character === "r") {
      tokens.push({ type: "variable", value: character });
      cursor += 1;
      expectsValue = false;
      continue;
    }
    if (character === "(") {
      tokens.push({ type: "left" });
      cursor += 1;
      expectsValue = true;
      continue;
    }
    if (character === ")") {
      tokens.push({ type: "right" });
      cursor += 1;
      expectsValue = false;
      continue;
    }
    if ("+-*/%".includes(character)) {
      if (expectsValue && character !== "-") {
        throw new Error(`Unexpected operator “${character}”.`);
      }
      tokens.push({
        type: "operator",
        value: expectsValue ? "neg" : (character as "+" | "-" | "*" | "/" | "%"),
      });
      cursor += 1;
      expectsValue = true;
      continue;
    }
    throw new Error(`Unsupported character “${character}”.`);
  }

  if (tokens.length === 0) throw new Error("Enter a relationship formula.");
  if (expectsValue) throw new Error("The formula ends before its final value.");
  return tokens;
}

function toPostfix(tokens: FormulaToken[]): OutputToken[] {
  const output: OutputToken[] = [];
  const operators: FormulaToken[] = [];

  for (const token of tokens) {
    if (token.type === "number" || token.type === "variable") {
      output.push(token);
      continue;
    }
    if (token.type === "left") {
      operators.push(token);
      continue;
    }
    if (token.type === "right") {
      while (operators.length && operators.at(-1)?.type !== "left") {
        output.push(operators.pop() as OutputToken);
      }
      if (operators.pop()?.type !== "left") throw new Error("A closing parenthesis has no match.");
      continue;
    }

    while (operators.at(-1)?.type === "operator") {
      const previous = operators.at(-1) as Extract<FormulaToken, { type: "operator" }>;
      const tighter = PRECEDENCE[previous.value] > PRECEDENCE[token.value];
      const equallyTightAndLeftAssociative =
        PRECEDENCE[previous.value] === PRECEDENCE[token.value] && token.value !== "neg";
      if (!tighter && !equallyTightAndLeftAssociative) break;
      output.push(operators.pop() as OutputToken);
    }
    operators.push(token);
  }

  while (operators.length) {
    const token = operators.pop();
    if (!token || token.type === "left" || token.type === "right") {
      throw new Error("An opening parenthesis has no match.");
    }
    output.push(token);
  }
  return output;
}

function applyOperator(operator: "+" | "-" | "*" | "/" | "%", left: number, right: number) {
  if (operator === "+") return left + right;
  if (operator === "-") return left - right;
  if (operator === "*") return left * right;
  if (operator === "/") return left / right;
  return left % right;
}
