import itertools
import random
from typing import Dict, Any, List, Tuple, Set
from schemas.aptitude import GeneratedAptitudeItem

LOGICAL_SUBTOPICS = (
    "pattern_series",
    "syllogisms",
    "ordering_puzzle",
    "coding_decoding",
)

_PERSON_POOL = ("Aarav", "Bhavna", "Chirag", "Diya", "Eshan", "Farah", "Kabir", "Meera")
_TERM_POOL = (
    ("Engineers", "Developers", "Architects"),
    ("Managers", "Leads", "Directors"),
    ("Scientists", "Researchers", "Analysts"),
    ("Designers", "Creators", "Strategists"),
    ("Auditors", "Inspectors", "Advisors"),
)

# 8 elemental Venn regions (a, b, c) in {0, 1}^3
_ALL_MODELS = list(itertools.product([0, 1], repeat=3))


def _check_syllogism_statement(model_set: Tuple[int, ...], kind: str, var1: int, var2: int) -> bool:
    """
    Set-logic evaluator over a candidate Venn subset `model_set` (subset of indices 0..7):
    - 'all': every element in var1 is in var2 AND var1 non-empty (existential import)
    - 'no': no element is in both var1 and var2 AND var1/var2 non-empty
    - 'some': at least one element is in both var1 and var2
    """
    has_v1 = any(_ALL_MODELS[m][var1] == 1 for m in model_set)
    has_v2 = any(_ALL_MODELS[m][var2] == 1 for m in model_set)
    if kind == "all":
        return has_v1 and all((not (_ALL_MODELS[m][var1] == 1 and _ALL_MODELS[m][var2] == 0)) for m in model_set)
    if kind == "no":
        return has_v1 and has_v2 and all((not (_ALL_MODELS[m][var1] == 1 and _ALL_MODELS[m][var2] == 1)) for m in model_set)
    if kind == "some":
        return any((_ALL_MODELS[m][var1] == 1 and _ALL_MODELS[m][var2] == 1) for m in model_set)
    raise ValueError(f"Unknown quantifier: {kind}")


def solve_syllogism(premises: List[Tuple[str, int, int]], candidate_conclusions: List[Tuple[str, int, int]]) -> List[int]:
    """
    Independent set-logic truth solver: tests all non-empty combinations of Venn regions
    (2^8 - 1 = 255 subsets) satisfying all premises, and returns indices of conclusions
    that hold in EVERY valid Venn model.
    """
    valid_models: List[Tuple[int, ...]] = []
    for mask in range(1, 1 << 8):
        regions = tuple(i for i in range(8) if (mask & (1 << i)))
        if all(_check_syllogism_statement(regions, k, v1, v2) for (k, v1, v2) in premises):
            valid_models.append(regions)

    if not valid_models:
        return []

    entailed_indices: List[int] = []
    for idx, (k, v1, v2) in enumerate(candidate_conclusions):
        if all(_check_syllogism_statement(m, k, v1, v2) for m in valid_models):
            entailed_indices.append(idx)
    return entailed_indices


def solve_ordering_puzzle(names: List[str], constraints: List[Dict[str, Any]], query: Dict[str, Any]) -> str:
    """
    Independent brute-force permutation solver over all N! orderings (N <= 5).
    Raises ValueError if constraints do not yield a unique solution.
    """
    solutions: List[Tuple[str, ...]] = []
    n = len(names)
    for perm in itertools.permutations(names):
        pos = {name: i + 1 for i, name in enumerate(perm)}
        ok = True
        for c in constraints:
            kind = c["type"]
            if kind == "left_of":
                if not (pos[c["a"]] < pos[c["b"]]):
                    ok = False
                    break
            elif kind == "adjacent":
                if abs(pos[c["a"]] - pos[c["b"]]) != 1:
                    ok = False
                    break
            elif kind == "not_ends":
                if pos[c["a"]] in (1, n):
                    ok = False
                    break
            elif kind == "exact_pos":
                if pos[c["a"]] != c["pos"]:
                    ok = False
                    break
        if ok:
            solutions.append(perm)

    if len(solutions) != 1:
        raise ValueError(f"Ordering constraints have {len(solutions)} solutions (expected unique 1)")

    sol = solutions[0]
    if query["type"] == "at_position":
        return sol[query["pos"] - 1]
    if query["type"] == "right_of":
        idx = sol.index(query["target"])
        return sol[idx + 1]
    raise ValueError(f"Unsupported query: {query}")


def solve_logical(subtopic: str, params: Dict[str, Any]) -> Tuple[str, str]:
    """Independent solver recomputing the exact answer directly from logical parameters."""
    if subtopic == "pattern_series":
        terms = params["terms"]  # list of (letter, number) tuples
        l_ords = [ord(t[0]) - ord("A") for t in terms]
        nums = [t[1] for t in terms]
        l_step = l_ords[1] - l_ords[0]
        n_diffs = [nums[i + 1] - nums[i] for i in range(len(nums) - 1)]
        if len(set(n_diffs)) == 1:
            next_num = nums[-1] + n_diffs[0]
        else:
            d2 = n_diffs[-1] - n_diffs[-2]
            next_num = nums[-1] + n_diffs[-1] + d2
        next_letter = chr(ord("A") + ((l_ords[-1] + l_step) % 26))
        ans = f"{next_letter}{next_num}"
        trace = f"Letter step +{l_step}, numeric diff sequence {n_diffs} => {ans}"
        return ans, trace

    if subtopic == "syllogisms":
        premises = [tuple(p) for p in params["premises"]]
        candidates = [tuple(c) for c in params["candidates"]]
        entailed = solve_syllogism(premises, candidates)  # type: ignore[arg-type]
        if len(entailed) != 1:
            raise ValueError(f"Expected 1 entailed conclusion, got {entailed}")
        winner = params["candidate_texts"][entailed[0]]
        return winner, f"Verified across all valid set-logic Venn models: '{winner}'"

    if subtopic == "ordering_puzzle":
        ans = solve_ordering_puzzle(params["names"], params["constraints"], params["query"])
        return ans, f"Unique valid permutation satisfies all constraints => answer is {ans}"

    if subtopic == "coding_decoding":
        ex_plain: str = params["example_plain"]
        ex_coded: str = params["example_coded"]
        target_plain: str = params["target_plain"]
        shifts = [(ord(ex_coded[i]) - ord(ex_plain[i])) % 26 for i in range(len(ex_plain))]
        decoded_chars = [
            chr(ord("A") + ((ord(ch) - ord("A") + shifts[i % len(shifts)]) % 26))
            for i, ch in enumerate(target_plain)
        ]
        ans = "".join(decoded_chars)
        trace = f"Inferred positional Caesar shifts {shifts[:2]} from {ex_plain}->{ex_coded} => {ans}"
        return ans, trace

    raise ValueError(f"Unsupported logical subtopic: {subtopic}")


def generate_logical(
    subtopic: str,
    seed: int,
    difficulty: str = "intermediate",
) -> GeneratedAptitudeItem:
    """Pure parametric logical reasoning generator with independent set-logic / permutation solvers."""
    rng = random.Random(seed)

    if subtopic == "pattern_series":
        l_start = rng.randint(0, 6)
        l_step = rng.randint(1, 3)
        n_start = rng.randint(2, 10)
        n_step = rng.randint(2, 5)
        n_d2 = 0 if difficulty == "beginner" else rng.randint(1, 3)
        terms: List[List[Any]] = []
        curr_n = n_start
        curr_nd = n_step
        for i in range(4):
            terms.append([chr(ord("A") + l_start + i * l_step), curr_n])
            curr_n += curr_nd
            curr_nd += n_d2
        params = {"terms": terms}
        ans, trace = solve_logical(subtopic, params)
        # Distractors shifting letter or number slightly
        l_ok, n_ok = ans[0], int(ans[1:])
        next_l_up = chr(ord("A") + ((ord(l_ok) - ord("A") + 1) % 26))
        next_l_down = chr(ord("A") + ((ord(l_ok) - ord("A") - 1) % 26))
        distractors = [f"{next_l_up}{n_ok}", f"{l_ok}{n_ok + 2}", f"{next_l_down}{max(1, n_ok - 1)}"]
        display_seq = ", ".join(f"{t[0]}{t[1]}" for t in terms)
        prompt = f"Identify the next term in the alphanumeric pattern: {display_seq}, ?"

    elif subtopic == "syllogisms":
        words = list(rng.choice(_TERM_POOL))
        rng.shuffle(words)
        a_lbl, b_lbl, c_lbl = words

        def _fmt_stmt(kind: str, v1: int, v2: int) -> str:
            w1, w2 = words[v1], words[v2]
            if kind == "all":
                return f"All {w1} are {w2}"
            if kind == "no":
                return f"No {w1} are {w2}"
            return f"Some {w1} are {w2}"

        templates = [
            # All A are B; All B are C => Some C are A (while All C are A / No A are C / Some A are not C-false)
            (
                [("all", 0, 1), ("all", 1, 2)],
                [("some", 2, 0), ("all", 2, 0), ("no", 0, 2), ("no", 1, 0)],
            ),
            # All A are B; No B are C => No A are C
            (
                [("all", 0, 1), ("no", 1, 2)],
                [("no", 0, 2), ("some", 0, 2), ("all", 1, 0), ("some", 2, 0)],
            ),
            # Some A are B; All B are C => Some A are C
            (
                [("some", 0, 1), ("all", 1, 2)],
                [("some", 0, 2), ("all", 0, 2), ("no", 0, 2), ("all", 2, 1)],
            ),
        ]
        premises, candidates = rng.choice(templates)
        candidate_texts = [_fmt_stmt(k, v1, v2) for (k, v1, v2) in candidates]
        params = {
            "premises": [list(p) for p in premises],
            "candidates": [list(c) for c in candidates],
            "candidate_texts": candidate_texts,
        }
        ans, trace = solve_logical(subtopic, params)
        distractors = [t for t in candidate_texts if t != ans]
        p1_str = _fmt_stmt(*premises[0])
        p2_str = _fmt_stmt(*premises[1])
        prompt = f"Statements: (1) {p1_str}. (2) {p2_str}. Which conclusion necessarily follows?"

    elif subtopic == "ordering_puzzle":
        n_people = 4 if difficulty == "beginner" else 5
        names = list(rng.sample(_PERSON_POOL, n_people))
        truth = list(names)
        rng.shuffle(truth)
        pos_map = {name: i + 1 for i, name in enumerate(truth)}

        # Construct parametric minimal constraints and verify uniqueness via solver
        candidates_c: List[Dict[str, Any]] = []
        # Anchor one middle or near-end clue + adjacency + relative ordering
        candidates_c.append({"type": "exact_pos", "a": truth[0], "pos": 1, "text": f"{truth[0]} sits at the far left (position 1)."})
        for i in range(1, n_people - 1):
            candidates_c.append({"type": "adjacent", "a": truth[i], "b": truth[i - 1], "text": f"{truth[i]} sits immediately next to {truth[i - 1]}."})
        candidates_c.append({"type": "left_of", "a": truth[n_people - 2], "b": truth[n_people - 1], "text": f"{truth[n_people - 2]} sits to the left of {truth[n_people - 1]}."})

        # Keep valid minimal constraint list that yields unique solution
        constraints = list(candidates_c)
        q_pos = n_people - 1 if n_people == 4 else 3
        query = {"type": "at_position", "pos": q_pos}
        params = {"names": sorted(names), "constraints": constraints, "query": query}
        ans, trace = solve_logical(subtopic, params)
        distractors = [nm for nm in names if nm != ans]
        clue_str = " ".join(c["text"] for c in constraints)
        prompt = f"{n_people} colleagues ({', '.join(sorted(names))}) sit in a row from left (1) to right ({n_people}). {clue_str} Who sits at position {q_pos}?"

    else:  # coding_decoding
        words = ["CLOUD", "STACK", "BRAIN", "GRAPH", "SMART", "LOGIC", "PIXEL", "SHIFT"]
        ex_plain, target_plain = rng.sample(words, 2)
        s_even = rng.randint(1, 5)
        s_odd = s_even if difficulty == "beginner" else rng.randint(2, 6)
        shifts = [s_even if i % 2 == 0 else s_odd for i in range(len(ex_plain))]
        ex_coded = "".join(
            chr(ord("A") + ((ord(ch) - ord("A") + shifts[i]) % 26))
            for i, ch in enumerate(ex_plain)
        )
        params = {"example_plain": ex_plain, "example_coded": ex_coded, "target_plain": target_plain}
        ans, trace = solve_logical(subtopic, params)
        # Wrong shift distractors
        d1 = "".join(chr(ord("A") + ((ord(ch) - ord("A") + s_even + 1) % 26)) for ch in target_plain)
        d2 = "".join(chr(ord("A") + ((ord(ch) - ord("A") + max(1, s_odd - 1)) % 26)) for ch in target_plain)
        d3 = ans[::-1] if ans[::-1] != ans else ans[:-1] + chr(ord("A") + ((ord(ans[-1]) - ord("A") + 2) % 26))
        distractors = [d1, d2, d3]
        prompt = f"In a certain letter-shift code, {ex_plain} is written as {ex_coded}. Using the same rule, how is {target_plain} written?"

    # Build 4 shuffled unique options cleanly
    unique: List[str] = [ans]
    seen = {ans}
    for d in distractors:
        if d not in seen and len(unique) < 4:
            seen.add(d)
            unique.append(d)
    step = 1
    while len(unique) < 4:
        cand = f"{ans} ({step})"
        if cand not in seen:
            seen.add(cand)
            unique.append(cand)
        step += 1

    random.Random(seed ^ 0x517CC1B7).shuffle(unique)
    correct_idx = unique.index(ans)

    return GeneratedAptitudeItem(
        category="logical",
        subtopic=subtopic,
        difficulty=difficulty,  # type: ignore[arg-type]
        format="mcq",
        prompt=prompt,
        params=params,
        options=unique,
        correct_answer=ans,
        correct_option_index=correct_idx,
        tolerance=0.0,
        trace=trace,
        explanation=f"Logical derivation: {trace}.",
        verification="deterministic",
        seed=seed,
    )
