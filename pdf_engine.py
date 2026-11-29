"""Conservative original PDF editing for uniquely mapped, equal-width text."""

import io

from pypdf import PdfReader, PdfWriter
from pypdf.generic import ContentStream, TextStringObject
from reportlab.pdfbase.pdfmetrics import stringWidth

STANDARD_FONTS = {
    "Courier", "Courier-Bold", "Courier-Oblique", "Courier-BoldOblique",
    "Helvetica", "Helvetica-Bold", "Helvetica-Oblique", "Helvetica-BoldOblique",
    "Times-Roman", "Times-Italic", "Times-Bold", "Times-BoldItalic",
}


def matching_text(stream, fonts, matches, page_index):
    font = None
    stack = []
    for operands, operator in stream.operations:
        if operator == b"q":
            stack.append(font)
        elif operator == b"Q":
            font = stack.pop() if stack else None
        elif operator == b"Tf":
            font = fonts.get(operands[0])
        elif operator in (b"Tj", b"'", b'"', b"TJ"):
            if operator == b"TJ":
                array = operands[0]
                text = "".join(str(item) for item in array if isinstance(item, TextStringObject))
                container, index = (array, 0) if len(array) == 1 else (None, 0)
            else:
                container, index = operands, len(operands) - 1
                text = str(container[index]) if isinstance(container[index], TextStringObject) else ""
            if text in matches:
                matches[text].append((page_index, container, index, font))


def modify_pdf(raw, changes):
    reader = PdfReader(io.BytesIO(bytes(raw)))
    if reader.is_encrypted:
        raise ValueError("Encrypted PDF unsupported")
    writer = PdfWriter(clone_from=reader)
    edits = [(old, new) for old, new in changes if old != new]
    matches = {old: [] for old, _ in edits}
    if len(matches) != len(edits):
        raise ValueError("Multiple changes target the same source text")

    streams = {}
    for page_index, page in enumerate(writer.pages):
        contents = page.get_contents()
        if contents is None:
            continue
        stream = ContentStream(contents, writer)
        resources = page.get("/Resources")
        fonts = resources.get_object().get("/Font", {}) if resources else {}
        fonts = fonts.get_object() if hasattr(fonts, "get_object") else fonts
        matching_text(stream, fonts, matches, page_index)
        streams[page_index] = stream

    changed_pages = set()
    for old, new in edits:
        if any(not value.isascii() or not value.isprintable() for value in (old, new)):
            raise ValueError("Replacement must use printable ASCII text")
        if len(matches[old]) != 1 or matches[old][0][1] is None:
            raise ValueError("Text is not uniquely mapped to a supported PDF text run")
        page_index, container, index, font_ref = matches[old][0]
        font = font_ref.get_object() if font_ref else None
        name = str(font.get("/BaseFont", ""))[1:] if font else ""
        if (not font or name not in STANDARD_FONTS or font.get("/ToUnicode")
                or font.get("/Widths") or font.get("/FontDescriptor")
                or str(font.get("/Subtype")) != "/Type1"
                or str(font.get("/Encoding", "/WinAnsiEncoding")) not in ("/WinAnsiEncoding", "/StandardEncoding")):
            raise ValueError("Unsupported embedded or custom font")
        if abs(stringWidth(old, name, 1000) - stringWidth(new, name, 1000)) > 0.001:
            raise ValueError("Replacement changes text width")
        container[index] = TextStringObject(new)
        changed_pages.add(page_index)

    for page_index in changed_pages:
        writer.pages[page_index].replace_contents(streams[page_index])
    output = io.BytesIO()
    writer.write(output)
    return output.getvalue()
