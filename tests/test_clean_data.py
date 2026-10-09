import unittest

import pandas as pd

from scripts.clean_data import clean


def row(invoice, stock, desc, qty, date, price, customer, country="United Kingdom"):
    return {
        "InvoiceNo": invoice,
        "StockCode": stock,
        "Description": desc,
        "Quantity": qty,
        "InvoiceDate": date,
        "UnitPrice": price,
        "CustomerID": customer,
        "Country": country,
    }


class CleanDataTest(unittest.TestCase):
    def test_unique_cancellation_removes_matching_sale(self):
        df, report = clean(pd.DataFrame([
            row("100", "A1", "Widget", 2, "2011-01-01 10:00", "1.25", 123),
            row("C101", "A1", "Widget", -2, "2011-01-02 10:00", "1.25", 123),
            row("102", "B1", "Keeper", 3, "2011-01-03 10:00", "2.00", 123),
        ]))

        self.assertEqual(df["StockCode"].tolist(), ["B1"])
        self.assertEqual(report["counts"]["matched_cancellations"], 1)
        self.assertEqual(report["rejected_rows_by_reason"]["matched_cancelled_sales"], 1)

    def test_ambiguous_cancellation_is_reported_not_guessed(self):
        df, report = clean(pd.DataFrame([
            row("100", "A1", "Widget", 2, "2011-01-01 10:00", "1.25", 123),
            row("101", "A1", "Widget", 2, "2011-01-01 11:00", "1.25", 123),
            row("C102", "A1", "Widget", -2, "2011-01-02 10:00", "1.25", 123),
        ]))

        self.assertEqual(len(df), 2)
        self.assertEqual(report["counts"]["ambiguous_cancellations"], 1)
        self.assertEqual(report["counts"].get("matched_cancellations", 0), 0)

    def test_missing_description_and_customer_are_documented(self):
        df, report = clean(pd.DataFrame([
            row("100", "A1", None, 1, "2011-01-01 10:00", "1.00", 123),
            row("101", "B1", "No customer", 1, "2011-01-01 10:00", "1.00", None),
            row("102", "C1", "Good", 1, "2011-01-01 10:00", "1.00", 123),
        ]))

        self.assertEqual(df["StockCode"].tolist(), ["C1"])
        self.assertEqual(report["rejected_rows_by_reason"]["missing_description"], 1)
        self.assertEqual(report["rejected_rows_by_reason"]["missing_customer_id"], 1)

    def test_cleaning_is_deterministic(self):
        raw = pd.DataFrame([
            row("100", "A1", "Widget", 1, "2011-01-01 10:00", "1.00", 123),
            row("100", "A1", "Widget", 1, "2011-01-01 10:00", "1.00", 123),
        ])
        first, first_report = clean(raw)
        second, second_report = clean(raw)

        pd.testing.assert_frame_equal(first.reset_index(drop=True), second.reset_index(drop=True))
        self.assertEqual(first_report, second_report)
        self.assertEqual(first_report["counts"]["duplicate_records"], 1)

    def test_malformed_quantity_is_rejected(self):
        df, report = clean(pd.DataFrame([
            row("100", "A1", "Bad quantity", "not-a-number", "2011-01-01 10:00", "1.00", 123),
            row("101", "B1", "Good", 1, "2011-01-01 10:00", "1.00", 123),
        ]))

        self.assertEqual(df["StockCode"].tolist(), ["B1"])
        self.assertEqual(report["rejected_rows_by_reason"]["invalid_quantity"], 1)


if __name__ == "__main__":
    unittest.main()
