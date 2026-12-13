"""Generic PDF checks consuming `ParsedDrawing` without touching PyMuPDF."""

from __future__ import annotations

from ..core import SHEETS, SHEET_TOLERANCE_MM
from ..models import Check, ParsedDrawing


def check_pdf(drawing: ParsedDrawing) -> list[Check]:
    """Check sheet size and extractable text on a parsed PDF drawing."""
    checks: list[Check] = []
    if not drawing.layouts:
        checks.append(Check("pdf.pages", False, "the file has no pages"))
        return checks

    sheet_results: list[tuple[str, float, float, str | None]] = []
    for page in drawing.layouts:
        short, long = sorted((float(page.paper_width), float(page.paper_height)))
        sheet = None
        for name, (w, h) in SHEETS.items():
            if abs(short - w) <= SHEET_TOLERANCE_MM and abs(long - h) <= SHEET_TOLERANCE_MM:
                sheet = name
                break
        sheet_results.append((page.name, short, long, sheet))

    if len(sheet_results) == 1:
        _, short, long, sheet = sheet_results[0]
        sheet_detail = f"{short:.0f} x {long:.0f} mm ({sheet or 'not an ISO A-series sheet'})"
    else:
        sheet_detail = "; ".join(
            f"{name}: {short:.0f} x {long:.0f} mm ({sheet or 'not an ISO A-series sheet'})"
            for name, short, long, sheet in sheet_results
        )
    checks.append(
        Check(
            "pdf.sheet",
            all(sheet is not None for _, _, _, sheet in sheet_results),
            sheet_detail,
        )
    )

    # A vector PDF of a drawing has text; a picture of a drawing does not.
    non_empty_texts = [item for item in drawing.texts if item.content.strip()]
    text = "\n".join(item.content.strip() for item in non_empty_texts).strip()
    if len(drawing.layouts) <= 1 or not text:
        text_detail = (
            f"{len(text)} characters of extractable text"
            if text
            else "no text layer: dimensions are pixels, not numbers"
        )
    else:
        pages_with_text = len({item.layout for item in non_empty_texts if item.layout}) or 1
        text_detail = (
            f"{len(text)} characters of extractable text across "
            f"{pages_with_text}/{len(drawing.layouts)} page(s)"
        )
    checks.append(Check("pdf.text", len(text) > 0, text_detail))
    return checks
