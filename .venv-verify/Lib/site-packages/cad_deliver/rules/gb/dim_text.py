"""A dimension whose text disagrees with the geometry it annotates.

Worse than a missing dimension: the drawing names a number the part does not
have, and it looks authoritative while doing it. A shop cuts to the number.

Only an *overridden* text can disagree. `""` and `"<>"` both make the CAD
application print the measured value, so there is nothing to compare there — that
is the normal, correct case and this rule stays silent about it.

A dimension style with `dimlfac != 1` is skipped: with a measurement factor in
play, the printed value is the geometry times that factor, and from the file
alone there is no way to tell a wrong text from a wrong factor. `drawing.scale`
reports the factor instead, which is where a human can see it.
"""

from __future__ import annotations

from ...models import (
    DIM_ABSOLUTE_TOLERANCE_MM,
    DIM_RELATIVE_TOLERANCE,
    ParsedDrawing,
    Severity,
    analyse_dim_texts,
)
from ..base import BaseStandardRule, Evidence, RuleContext, RuleResult, register_rule
from ..codes import Code

RELATIVE_TOLERANCE = DIM_RELATIVE_TOLERANCE
ABSOLUTE_TOLERANCE_MM = DIM_ABSOLUTE_TOLERANCE_MM


@register_rule
class DimTextRule(BaseStandardRule):
    rule_id = "gb.dim_text"
    gb_ref = "GB/T 4458.4-2003"
    layer = "standard"
    default_severity = Severity.ERROR

    def check(self, drawing: ParsedDrawing, ctx: RuleContext) -> list[RuleResult]:
        code = Code.DIM_TEXT_MISMATCH.value
        analysis = analyse_dim_texts(drawing.dimensions)

        # A scaled view is not a wrong value. When the ratios agree (or a single
        # dimension lands on a standard drawing scale), the sheet is scaled and
        # this rule abstains rather than guessing.
        if analysis.scale_ratio is not None:
            return [
                RuleResult(
                    rule_id=self.rule_id,
                    code=code,
                    ok=True,
                    severity=ctx.severity(code, self.default_severity),
                    detail=(
                        f"every overridden dimension reads {analysis.scale_ratio:.4g}x the measured "
                        f"length ({analysis.scaled_count} of them), so the view is scaled and the "
                        "text states model values - not a text mismatch"
                    ),
                    evidence=[
                        Evidence("measured", "scale ratio", f"{analysis.scale_ratio:.4g}"),
                        Evidence("count", "dimensions", str(analysis.scaled_count)),
                    ],
                    applicable=False,
                )
            ]

        if not analysis.compared:
            return [
                RuleResult(
                    rule_id=self.rule_id,
                    code=code,
                    ok=True,
                    severity=ctx.severity(code, self.default_severity),
                    detail="no dimension text was overridden, so every value comes from the geometry",
                    evidence=[Evidence("count", "skipped (dimlfac)", str(analysis.skipped_factor))],
                )
            ]

        if not analysis.mismatched:
            return [
                RuleResult(
                    rule_id=self.rule_id,
                    code=code,
                    ok=True,
                    severity=ctx.severity(code, self.default_severity),
                    detail=(
                        f"{analysis.compared} overridden dimension text(s), all within "
                        f"{RELATIVE_TOLERANCE:.1%} of the measured geometry"
                    ),
                    evidence=[Evidence("count", "compared", str(analysis.compared))],
                )
            ]

        mismatched = analysis.mismatched
        preview = "; ".join(
            f"handle {handle}: text says {shown:g}, geometry measures {expected:g}"
            for handle, shown, expected in mismatched[:4]
        )
        worst = max(mismatched, key=lambda item: abs(item[1] - item[2]) / (abs(item[2]) or 1.0))
        deviation = abs(worst[1] - worst[2]) / (abs(worst[2]) or 1.0)

        return [
            RuleResult(
                rule_id=self.rule_id,
                code=code,
                ok=False,
                severity=ctx.severity(code, self.default_severity),
                detail=(
                    f"{len(mismatched)} of {analysis.compared} overridden dimension text(s) disagree with "
                    f"the geometry: {preview}"
                ),
                evidence=[
                    Evidence("count", "mismatched", str(len(mismatched))),
                    Evidence("count", "compared", str(analysis.compared)),
                    Evidence("measured", "worst deviation", f"{deviation:.2%}"),
                    Evidence("location", "handles", ", ".join(h for h, _, _ in mismatched[:4])),
                ],
                fix=(
                    f"correct the dimension text on handle {worst[0]} to {worst[2]:g}, "
                    "or restore the geometry it annotates; do not leave a value the part does not have"
                ),
            )
        ]