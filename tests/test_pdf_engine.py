import io
import unittest

from pypdf import PdfReader
from reportlab.pdfgen import canvas

from pdf_engine import modify_pdf


def fixture(*pages):
    stream = io.BytesIO()
    pdf = canvas.Canvas(stream, pagesize=(400, 500))
    for lines in pages:
        pdf.setFont("Courier", 11)
        for index, line in enumerate(lines):
            pdf.drawString(40, 450 - 22 * index, line)
        pdf.linkURL("https://example.test", (40, 445, 100, 460))
        pdf.showPage()
    pdf.save()
    return stream.getvalue()


class OriginalPdfTest(unittest.TestCase):
    def test_replacements_use_the_original_text_snapshot(self):
        raw = fixture(["Java", "Ruby", "Retained"], ["Other"])
        result = modify_pdf(raw, [("Java", "Ruby"), ("Ruby", "Rust")])
        source = PdfReader(io.BytesIO(raw))
        output = PdfReader(io.BytesIO(result))
        self.assertEqual(output.pages[0].extract_text().splitlines(), ["Ruby", "Rust", "Retained"])
        self.assertEqual(output.pages[1].extract_text(), source.pages[1].extract_text())
        for original, changed in zip(source.pages, output.pages):
            self.assertEqual(original.mediabox, changed.mediabox)
            self.assertEqual(changed["/Annots"][0].get_object()["/A"]["/URI"], "https://example.test")

    def test_rejects_ambiguous_text(self):
        with self.assertRaisesRegex(ValueError, "not uniquely mapped"):
            modify_pdf(fixture(["Java"], ["Java"]), [("Java", "Rust")])

    def test_rejects_width_changes(self):
        with self.assertRaisesRegex(ValueError, "changes text width"):
            modify_pdf(fixture(["Java"]), [("Java", "JavaScript")])

    def test_rejects_unmapped_and_non_ascii_replacements(self):
        raw = fixture(["Java"])
        with self.assertRaisesRegex(ValueError, "not uniquely mapped"):
            modify_pdf(raw, [("Ruby", "Rust")])
        with self.assertRaisesRegex(ValueError, "printable ASCII"):
            modify_pdf(raw, [("Java", "Café")])


if __name__ == "__main__":
    unittest.main()
