"""Conservative local PDF replacement: only identical-width glyph sequences.
Reject ambiguous matches, custom encodings and unsupported text operators.
"""
import io
from reportlab.pdfbase.pdfmetrics import stringWidth
from pypdf import PdfReader, PdfWriter
from pypdf.generic import ContentStream, TextStringObject

def modify_pdf(raw, changes):
    reader = PdfReader(io.BytesIO(bytes(raw)))
    if reader.is_encrypted:
        raise ValueError("Encrypted PDF unsupported")
    writer = PdfWriter(clone_from=reader)
    for old, new in changes:
        if old == new:
            continue
        if not old.isascii() or not new.isascii() or not old.isprintable() or not new.isprintable():
            raise ValueError("Replacement must use printable ASCII text")
        matches = []
        for page in writer.pages:
            stream = ContentStream(page.get_contents(), writer)
            font = None
            stack = []
            for operands, op in stream.operations:
                if op == b"q":
                    stack.append(font)
                elif op == b"Q":
                    font = stack.pop() if stack else None
                elif op == b"Tf":
                    font = page["/Resources"]["/Font"][operands[0]].get_object()
                elif op == b"Tj" and isinstance(operands[0], TextStringObject) and str(operands[0]) == old:
                    matches.append((page, stream, operands, font))
        if len(matches) != 1:
            raise ValueError("Text is not uniquely mapped to a supported PDF text run")
        page, stream, operands, font = matches[0]
        standard = ("Courier", "Courier-Bold", "Courier-Oblique", "Courier-BoldOblique",
                    "Helvetica", "Helvetica-Bold", "Helvetica-Oblique", "Helvetica-BoldOblique",
                    "Times-Roman", "Times-Bold", "Times-Italic", "Times-BoldItalic")
        name = str(font.get("/BaseFont", ""))[1:] if font else ""
        if (not font or name not in standard or font.get("/ToUnicode")
                or font.get("/Widths") or font.get("/FontDescriptor")
                or str(font.get("/Subtype")) != "/Type1"
                or str(font.get("/Encoding", "/WinAnsiEncoding")) not in ("/WinAnsiEncoding", "/StandardEncoding")):
            raise ValueError("Unsupported embedded or custom font")
        if abs(stringWidth(old, name, 1000) - stringWidth(new, name, 1000)) > 0.001:
            raise ValueError("Replacement changes text width; safe reflow unavailable")
        operands[0] = TextStringObject(new)
        page.replace_contents(stream)
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()
