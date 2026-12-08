"""Per-function cyclomatic complexity for Python files, using the stdlib ast module.

Reads {"root": str, "files": [relative paths]} on stdin, writes
{"files": {path: {total, max, count, top}}, "skipped": [paths]} on stdout.

decisions is the number of branch points in the file: the sum of (function
complexity - 1) over its functions, plus module-level branches. That is the number
that compares a file made of many small functions with one made of a single large
one, and it is what the report ranks on. total is the plain sum of function
complexities, kept for the per-function table.
"""
import ast
import json
import os
import sys

DECISION = (ast.If, ast.IfExp, ast.For, ast.AsyncFor, ast.While, ast.ExceptHandler)


def walk_own(node):
    """Walk a function body without descending into nested functions or classes."""
    out = []
    stack = list(ast.iter_child_nodes(node))
    while stack:
        child = stack.pop()
        if isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda, ast.ClassDef)):
            continue
        out.append(child)
        stack.extend(ast.iter_child_nodes(child))
    return out


def complexity_of(node):
    total = 1
    for child in walk_own(node):
        if isinstance(child, DECISION):
            total += 1
        elif isinstance(child, ast.BoolOp):
            total += max(0, len(child.values) - 1)
        elif isinstance(child, ast.comprehension):
            total += 1 + len(child.ifs)
        elif isinstance(child, ast.Match):
            total += max(0, len(child.cases) - 1)
    return total


def module_complexity(tree):
    """Module-level statements outside any function still carry branches."""
    total = 0
    for node in tree.body:
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            continue
        total += complexity_of(node) - 1
    return total


def analyse(path):
    try:
        with open(path, encoding="utf-8", errors="replace") as fh:
            source = fh.read()
        tree = ast.parse(source)
    except Exception:
        return None
    funcs = []
    for node in ast.walk(tree):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            funcs.append(
                {
                    "name": node.name,
                    "line": node.lineno,
                    "complexity": complexity_of(node),
                }
            )
    funcs.sort(key=lambda f: (-f["complexity"], f["line"]))
    module = module_complexity(tree)
    total = sum(f["complexity"] for f in funcs) + module
    return {
        "total": total,
        "decisions": sum(f["complexity"] - 1 for f in funcs) + module,
        "max": funcs[0]["complexity"] if funcs else 1,
        "count": len(funcs),
        "top": funcs[:5],
    }


def main():
    payload = json.load(sys.stdin)
    root = payload["root"]
    out = {}
    skipped = []
    for rel in payload["files"]:
        res = analyse(os.path.join(root, rel))
        if res is None:
            skipped.append(rel)
        else:
            out[rel] = res
    json.dump({"files": out, "skipped": skipped}, sys.stdout)


if __name__ == "__main__":
    main()
