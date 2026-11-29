"""Conservative local PDF replacement: only identical-width glyph sequences.
Reject ambiguous matches, custom encodings and unsupported text operators.
"""
import io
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
        if not old.isascii() or not new.isascii() or len(old) != len(new):
            raise ValueError("Replacement must use equal-length ASCII text")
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
        if not font or str(font.get("/BaseFont")) not in ("/Courier", "/Courier-Bold", "/Courier-Oblique", "/Courier-BoldOblique") or font.get("/ToUnicode") or str(font.get("/Encoding", "/WinAnsiEncoding")) not in ("/WinAnsiEncoding", "/StandardEncoding"):
            raise ValueError("Font cannot be safely replaced without changing spacing")
        operands[0] = TextStringObject(new)
        page.replace_contents(stream)
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()
