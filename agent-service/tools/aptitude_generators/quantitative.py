import math
import random
from typing import Dict, Any, List, Tuple, Optional
from schemas.aptitude import GeneratedAptitudeItem

QUANTITATIVE_SUBTOPICS = (
    "percentages",
    "ratios",
    "averages",
    "time_and_work",
    "speed_distance_time",
    "interest",
    "number_series",
)


def _format_num(val: float, is_int_preferred: bool = False) -> Tuple[str, float]:
    """Return canonical display string and tolerance (0.0 for integers, 0.01 for decimals)."""
    rounded = round(float(val), 2)
    if abs(rounded - round(rounded)) < 1e-6 or is_int_preferred and abs(val - round(val)) < 1e-6:
        return str(int(round(rounded))), 0.0
    # Strip trailing zeros cleanly (e.g. 12.50 -> 12.5)
    s = f"{rounded:.2f}".rstrip("0").rstrip(".")
    return s, 0.01


def _build_mcq_options(
    correct_str: str,
    distractors: List[str],
    seed: int,
) -> Tuple[List[str], int]:
    """Construct 4 unique MCQ options containing exact one match shuffled deterministically."""
    unique: List[str] = [correct_str]
    seen = {correct_str}
    for d in distractors:
        if d not in seen and len(unique) < 4:
            seen.add(d)
            unique.append(d)

    rng = random.Random(seed ^ 0x9E3779B9)
    step = 1
    while len(unique) < 4:
        try:
            base = float(correct_str)
            alt_val = base + (step if step % 2 == 1 else -step)
            if alt_val <= 0:
                alt_val = base + step + 2
            cand, _ = _format_num(alt_val)
        except ValueError:
            cand = f"Option {len(unique) + step}"
        if cand not in seen:
            seen.add(cand)
            unique.append(cand)
        step += 1

    rng.shuffle(unique)
    idx = unique.index(correct_str)
    return unique, idx


def solve_quantitative(subtopic: str, params: Dict[str, Any]) -> Tuple[str, float, str]:
    """
    Independent mathematical solver recomputing the canonical answer directly from parameters.
    Returns (answer_str, tolerance, trace).
    """
    if subtopic == "percentages":
        variant = params["variant"]
        if variant == "successive":
            base = params["base"]
            p1 = params["p1"]
            p2 = params["p2"]
            final_val = base * (100 + p1) * (100 - p2) / 10000.0
            ans_str, tol = _format_num(final_val)
            trace = f"{base} * (1 + {p1}/100) * (1 - {p2}/100) = {ans_str}"
            return ans_str, tol, trace
        else:
            p_inc = params["p_inc"]
            # Reverse reduction % needed to return to 100 from 100 + p_inc
            req_pct = (p_inc / (100.0 + p_inc)) * 100.0
            ans_str, tol = _format_num(req_pct)
            trace = f"Reduction % = ({p_inc} / (100 + {p_inc})) * 100 = {ans_str}%"
            return ans_str, tol, trace

    if subtopic == "ratios":
        a = params["a"]
        b = params["b"]
        total = params["total"]
        target_part = params["target_part"]  # "first" or "second"
        unit = total / (a + b)
        val = unit * (a if target_part == "first" else b)
        ans_str, tol = _format_num(val)
        trace = f"Unit share = {total}/({a}+{b}) = {unit:.2f}; target = {ans_str}"
        return ans_str, tol, trace

    if subtopic == "averages":
        n = params["n"]
        avg = params["avg"]
        old_w = params["old_w"]
        new_w = params["new_w"]
        new_avg = (n * avg - old_w + new_w) / n
        ans_str, tol = _format_num(new_avg)
        trace = f"({n}*{avg} - {old_w} + {new_w}) / {n} = {ans_str}"
        return ans_str, tol, trace

    if subtopic == "time_and_work":
        d1 = params["d1"]
        d2 = params["d2"]
        # Combined time = (d1 * d2) / (d1 + d2)
        combined = (d1 * d2) / (d1 + d2)
        ans_str, tol = _format_num(combined)
        trace = f"Combined rate = 1/{d1} + 1/{d2} => days = ({d1}*{d2})/({d1}+{d2}) = {ans_str}"
        return ans_str, tol, trace

    if subtopic == "speed_distance_time":
        v1 = params["v1"]
        v2 = params["v2"]
        # Harmonic mean for equal outbound and return distance
        avg_speed = (2.0 * v1 * v2) / (v1 + v2)
        ans_str, tol = _format_num(avg_speed)
        trace = f"Average speed = 2*{v1}*{v2}/({v1}+{v2}) = {ans_str}"
        return ans_str, tol, trace

    if subtopic == "interest":
        variant = params["variant"]
        p = params["p"]
        r = params["r"]
        t = params["t"]
        if variant == "simple":
            si = (p * r * t) / 100.0
            ans_str, tol = _format_num(si)
            trace = f"SI = ({p} * {r} * {t}) / 100 = {ans_str}"
            return ans_str, tol, trace
        else:
            # 2-year CI - SI difference = P * (r/100)^2
            diff = p * ((r / 100.0) ** 2)
            ans_str, tol = _format_num(diff)
            trace = f"CI - SI (2 yrs) = {p} * ({r}/100)^2 = {ans_str}"
            return ans_str, tol, trace

    if subtopic == "number_series":
        terms = list(params["terms"])
        diffs = [terms[i + 1] - terms[i] for i in range(len(terms) - 1)]
        if len(set(diffs)) == 1:
            next_val = terms[-1] + diffs[0]
            trace = f"Constant step +{diffs[0]} => {terms[-1]} + {diffs[0]} = {next_val}"
        else:
            d2 = [diffs[i + 1] - diffs[i] for i in range(len(diffs) - 1)]
            next_diff = diffs[-1] + d2[-1]
            next_val = terms[-1] + next_diff
            trace = f"Second diff +{d2[-1]} => next diff {next_diff} => {terms[-1]} + {next_diff} = {next_val}"
        ans_str, tol = _format_num(next_val, is_int_preferred=True)
        return ans_str, tol, trace

    raise ValueError(f"Unsupported quantitative subtopic: {subtopic}")


def generate_quantitative(
    subtopic: str,
    seed: int,
    difficulty: str = "intermediate",
) -> GeneratedAptitudeItem:
    """Pure parametric quantitative generator pairing MCQ & numeric formats with an independent solver check."""
    rng = random.Random(seed)
    fmt = "numeric" if (subtopic in {"averages", "number_series"} and seed % 2 == 0) else "mcq"

    if subtopic == "percentages":
        if difficulty == "beginner":
            base = rng.choice([200, 400, 500, 800, 1000, 1200])
            p1 = rng.choice([10, 20, 25, 30])
            p2 = rng.choice([10, 20, 25])
            params = {"variant": "successive", "base": base, "p1": p1, "p2": p2}
            prompt = (
                f"A product priced at {base} is first increased by {p1}% and then discounted by {p2}%. "
                f"What is its final price?"
            )
            distractors = [
                _format_num(base * (1 + (p1 - p2) / 100.0))[0],
                _format_num(base * (1 + (p1 + p2) / 100.0))[0],
                _format_num(base - (p1 - p2))[0],
            ]
        else:
            p_inc = rng.choice([10, 20, 25, 50, 60] if difficulty == "intermediate" else [12, 15, 25, 40, 75])
            params = {"variant": "reverse", "p_inc": p_inc}
            prompt = (
                f"A budget rises by {p_inc}%. By what percentage (rounded to 2 decimal places if needed) "
                f"must the new budget be reduced to restore the original amount?"
            )
            distractors = [
                _format_num(p_inc)[0],
                _format_num(p_inc * 0.8)[0],
                _format_num((p_inc / 100.0) * (100 - p_inc))[0],
            ]

    elif subtopic == "ratios":
        pairs = [(2, 3), (3, 5), (4, 5), (3, 7), (5, 7), (4, 7)]
        a, b = rng.choice(pairs)
        mult = rng.randint(4, 15 if difficulty == "beginner" else 35)
        total = (a + b) * mult
        target_part = rng.choice(["first", "second"])
        params = {"a": a, "b": b, "total": total, "target_part": target_part}
        label = "first" if target_part == "first" else "second"
        prompt = f"An amount of {total} is split between two departments in the ratio {a}:{b}. What is the {label} share?"
        other_val = mult * (b if target_part == "first" else a)
        distractors = [
            _format_num(other_val)[0],
            _format_num(total / 2.0)[0],
            _format_num(mult * abs(a - b))[0],
        ]

    elif subtopic == "averages":
        n = rng.randint(4, 10)
        avg = rng.randint(20, 65)
        delta_sum = n * rng.randint(1, 5) * rng.choice([-1, 1])
        old_w = rng.randint(25, 70)
        new_w = old_w + delta_sum
        while new_w <= 0:
            old_w += 20
            new_w = old_w + delta_sum
        params = {"n": n, "avg": avg, "old_w": old_w, "new_w": new_w}
        prompt = (
            f"The average score of {n} candidates is {avg}. When one score of {old_w} is replaced "
            f"with {new_w}, what is the new average?"
        )
        distractors = [
            _format_num(avg + delta_sum)[0],
            _format_num((old_w + new_w) / 2.0)[0],
            _format_num(avg + (delta_sum / max(1, n - 1)))[0],
        ]

    elif subtopic == "time_and_work":
        clean_pairs = [(6, 12), (10, 15), (12, 24), (15, 30), (20, 30), (12, 36), (8, 24), (10, 40)]
        d1, d2 = rng.choice(clean_pairs)
        if difficulty == "advanced":
            d1, d2 = rng.choice([(9, 18), (12, 20), (14, 21), (15, 25), (18, 27)])
        params = {"d1": d1, "d2": d2}
        prompt = (
            f"Worker A completes a task in {d1} days and Worker B completes the same task in {d2} days. "
            f"Working together, how many days will they take?"
        )
        distractors = [
            _format_num((d1 + d2) / 2.0)[0],
            _format_num(d1 + d2)[0],
            _format_num(abs(d1 - d2))[0],
        ]

    elif subtopic == "speed_distance_time":
        speed_pairs = [(20, 30), (30, 60), (40, 60), (45, 90), (24, 40), (36, 54), (50, 75)]
        v1, v2 = rng.choice(speed_pairs)
        params = {"v1": v1, "v2": v2}
        prompt = (
            f"A courier travels from Hub A to Hub B at {v1} km/h and returns along the same route at {v2} km/h. "
            f"What is the average speed for the round trip in km/h?"
        )
        distractors = [
            _format_num((v1 + v2) / 2.0)[0],
            _format_num(v1 + v2)[0],
            _format_num(math.sqrt(v1 * v2))[0],
        ]

    elif subtopic == "interest":
        if difficulty == "beginner":
            p = rng.choice([1000, 1500, 2000, 2500, 4000, 5000])
            r = rng.choice([5, 6, 8, 10, 12])
            t = rng.choice([2, 3, 4])
            params = {"variant": "simple", "p": p, "r": r, "t": t}
            prompt = f"What simple interest is earned on a principal of {p} at {r}% per annum for {t} years?"
            distractors = [
                _format_num((p * r) / 100.0)[0],
                _format_num(p + (p * r * t) / 100.0)[0],
                _format_num((p * r * (t + 1)) / 100.0)[0],
            ]
        else:
            p = rng.choice([2000, 4000, 5000, 8000, 10000, 20000])
            r = rng.choice([5, 10, 12, 15, 20])
            params = {"variant": "ci_si_diff", "p": p, "r": r, "t": 2}
            prompt = (
                f"Find the difference between annually compounded interest and simple interest on {p} "
                f"at {r}% per annum over 2 years."
            )
            distractors = [
                _format_num((p * r * 2) / 100.0)[0],
                _format_num(p * (r / 100.0))[0],
                _format_num(p * ((r / 100.0) ** 2) * 2)[0],
            ]

    else:  # number_series
        start = rng.randint(2, 15)
        if difficulty == "beginner":
            step = rng.randint(3, 12)
            terms = [start + i * step for i in range(5)]
            distractors = [_format_num(terms[-1] + step + 2)[0], _format_num(terms[-1] + step - 1)[0], _format_num(terms[-1] * 2)[0]]
        else:
            d0 = rng.randint(2, 6)
            d2 = rng.randint(2, 5)
            terms = [start]
            curr_diff = d0
            for _ in range(4):
                terms.append(terms[-1] + curr_diff)
                curr_diff += d2
            distractors = [
                _format_num(terms[-1] + (terms[-1] - terms[-2]))[0],
                _format_num(terms[-1] + curr_diff + 2)[0],
                _format_num(terms[-1] + curr_diff - d2)[0],
            ]
        params = {"terms": terms}
        prompt = f"Find the next number in the sequence: {', '.join(str(x) for x in terms)}, ?"

    ans_str, tol, trace = solve_quantitative(subtopic, params)
    explanation = f"Step-by-step derivation: {trace}."

    if fmt == "mcq":
        options, correct_idx = _build_mcq_options(ans_str, distractors, seed)
        return GeneratedAptitudeItem(
            category="quantitative",
            subtopic=subtopic,
            difficulty=difficulty,  # type: ignore[arg-type]
            format="mcq",
            prompt=prompt,
            params=params,
            options=options,
            correct_answer=ans_str,
            correct_option_index=correct_idx,
            tolerance=tol,
            trace=trace,
            explanation=explanation,
            verification="deterministic",
            seed=seed,
        )

    return GeneratedAptitudeItem(
        category="quantitative",
        subtopic=subtopic,
        difficulty=difficulty,  # type: ignore[arg-type]
        format="numeric",
        prompt=prompt,
        params=params,
        options=None,
        correct_answer=ans_str,
        correct_option_index=None,
        tolerance=tol,
        trace=trace,
        explanation=explanation,
        verification="deterministic",
        seed=seed,
    )
