/**
 * Recursive-descent evaluator for signature formula fields.
 * References: `{field:<signatureFields id>}` — curly braces required.
 * Operators: + - * / with parentheses.
 * Functions: round(x,n), if(cond,a,b), sum(...)
 */

export type FormulaEvalResult =
  | { ok: true; value: number }
  | { ok: false; error: string };

type Lookup = (fieldId: string) => string | undefined;

export function validateFormulaSyntax(expr: string): { ok: true } | { ok: false; error: string } {
  const r = evaluateFormula(expr, () => "0");
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true };
}

function parseNumberFromFieldRaw(raw: string | undefined): number {
  const t = (raw ?? "").trim();
  if (!t) return 0;
  const n = Number(t.replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
}

type Tok =
  | { k: "num"; v: number }
  | { k: "ident"; v: string }
  | { k: "field"; id: string }
  | { k: "+" | "-" | "*" | "/" | "(" | ")" | "," };

function tokenize(s: string): Tok[] | { error: string } {
  const out: Tok[] = [];
  let i = 0;
  const skipWs = () => {
    while (i < s.length && /\s/.test(s[i])) i++;
  };

  while (true) {
    skipWs();
    if (i >= s.length) break;

    const c = s[i];
    if (c === "{" ) {
      const rest = s.slice(i);
      const m = /^\{field:([^}]+)\}/.exec(rest);
      if (!m) return { error: `Bad field reference at ${i}` };
      out.push({ k: "field", id: m[1].trim() });
      i += m[0].length;
      continue;
    }
    if (/[0-9.]/.test(c)) {
      let j = i;
      while (j < s.length && /[0-9.]/.test(s[j])) j++;
      const raw = s.slice(i, j);
      const n = Number(raw);
      if (!Number.isFinite(n)) return { error: `Invalid number "${raw}"` };
      out.push({ k: "num", v: n });
      i = j;
      continue;
    }
    if (/[a-zA-Z_]/.test(c)) {
      let j = i + 1;
      while (j < s.length && /[a-zA-Z0-9_]/.test(s[j])) j++;
      out.push({ k: "ident", v: s.slice(i, j) });
      i = j;
      continue;
    }
    if ("+-*/(),".includes(c)) {
      const op = c as "+" | "-" | "*" | "/" | "(" | ")" | ",";
      out.push({ k: op });
      i++;
      continue;
    }
    return { error: `Unexpected character "${c}" at ${i}` };
  }
  return out;
}

class Parser {
  private toks: Tok[];
  private i = 0;

  constructor(toks: Tok[]) {
    this.toks = toks;
  }

  private peek(): Tok | undefined {
    return this.toks[this.i];
  }

  private eat(): Tok | undefined {
    return this.toks[this.i++];
  }

  isFullyConsumed(): boolean {
    return this.i >= this.toks.length;
  }

  parseExpr(lookup: Lookup): FormulaEvalResult {
    return this.additive(lookup);
  }

  private additive(lookup: Lookup): FormulaEvalResult {
    let left = this.multiplicative(lookup);
    if (!left.ok) return left;
    let acc = left.value;
    while (true) {
      const p = this.peek();
      if (!p || (p.k !== "+" && p.k !== "-")) break;
      this.eat();
      const right = this.multiplicative(lookup);
      if (!right.ok) return right;
      acc = p.k === "+" ? acc + right.value : acc - right.value;
    }
    return { ok: true, value: acc };
  }

  private multiplicative(lookup: Lookup): FormulaEvalResult {
    let left = this.unary(lookup);
    if (!left.ok) return left;
    let acc = left.value;
    while (true) {
      const p = this.peek();
      if (!p || (p.k !== "*" && p.k !== "/")) break;
      this.eat();
      const right = this.unary(lookup);
      if (!right.ok) return right;
      if (p.k === "*") acc *= right.value;
      else {
        if (right.value === 0) return { ok: false, error: "Division by zero" };
        acc /= right.value;
      }
    }
    return { ok: true, value: acc };
  }

  private unary(lookup: Lookup): FormulaEvalResult {
    const p = this.peek();
    if (p?.k === "-") {
      this.eat();
      const v = this.unary(lookup);
      if (!v.ok) return v;
      return { ok: true, value: -v.value };
    }
    return this.primary(lookup);
  }

  private primary(lookup: Lookup): FormulaEvalResult {
    const p = this.peek();
    if (!p) return { ok: false, error: "Unexpected end of expression" };

    if (p.k === "num") {
      this.eat();
      return { ok: true, value: p.v };
    }

    if (p.k === "field") {
      this.eat();
      const raw = lookup(p.id);
      return { ok: true, value: parseNumberFromFieldRaw(raw) };
    }

    if (p.k === "ident") {
      const name = p.v.toLowerCase();
      this.eat();
      const open = this.peek();
      if (open?.k !== "(") {
        return { ok: false, error: `Unknown identifier "${p.v}"` };
      }
      this.eat();
      const args: number[] = [];
      if (this.peek()?.k === ")") {
        this.eat();
      } else {
        while (true) {
          const e = this.additive(lookup);
          if (!e.ok) return e;
          args.push(e.value);
          const nx = this.peek();
          if (nx?.k === ",") {
            this.eat();
            continue;
          }
          if (nx?.k === ")") {
            this.eat();
            break;
          }
          return { ok: false, error: "Expected ',' or ')'" };
        }
      }

      if (name === "round") {
        if (args.length !== 2)
          return { ok: false, error: "round() expects 2 arguments" };
        const fac = 10 ** Math.max(0, Math.min(20, Math.round(args[1])));
        return { ok: true, value: Math.round(args[0] * fac) / fac };
      }
      if (name === "sum") {
        return { ok: true, value: args.reduce((a, b) => a + b, 0) };
      }
      if (name === "if") {
        if (args.length !== 3)
          return { ok: false, error: "if() expects 3 arguments" };
        const cond = args[0];
        const truthy = cond !== 0 && !Number.isNaN(cond);
        return { ok: true, value: truthy ? args[1] : args[2] };
      }
      return { ok: false, error: `Unknown function "${p.v}"` };
    }

    if (p.k === "(") {
      this.eat();
      const inner = this.additive(lookup);
      if (!inner.ok) return inner;
      const cl = this.peek();
      if (cl?.k !== ")") return { ok: false, error: "Missing ')'" };
      this.eat();
      return inner;
    }

    return { ok: false, error: `Unexpected token in expression` };
  }
}

export function evaluateFormula(
  expr: string,
  lookup: Lookup,
): FormulaEvalResult {
  const trimmed = expr.trim();
  if (!trimmed) return { ok: false, error: "Empty formula" };

  const tokd = tokenize(trimmed);
  if (!Array.isArray(tokd)) {
    return { ok: false, error: tokd.error };
  }
  const toks = tokd;
  const parser = new Parser(toks);
  const result = parser.parseExpr(lookup);
  if (!result.ok) return result;
  if (!parser.isFullyConsumed()) {
    return { ok: false, error: "Trailing tokens after expression" };
  }
  return result;
}

/** Format computed number for display / PDF (trim trailing zeros). */
export function formatFormulaNumber(n: number): string {
  if (Number.isInteger(n)) return String(n);
  const s = n.toFixed(6).replace(/\.?0+$/, "");
  return s;
}
