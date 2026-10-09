#!/usr/bin/env python3
"""
Job: Sales by Product (total revenue per product)
Mapper
  Input : one cleaned transaction per line (tab-separated)
          InvoiceNo, StockCode, Description, Quantity, InvoiceDate, UnitPrice, CustomerID, Country
  Output: <StockCode|Description> TAB <revenue in integer minor units>
"""
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
import sys


def price_to_minor_units(value):
    try:
        return int(Decimal(value).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP) * 100)
    except (InvalidOperation, ValueError):
        return None


def main():
    malformed = 0
    for line in sys.stdin:
        fields = line.rstrip("\n").split("\t")
        if len(fields) != 8:
            malformed += 1
            continue  # skip malformed lines
        _, stock_code, description, quantity, invoice_date, unit_price, _, country = fields
        try:
            quantity = int(quantity)
        except ValueError:
            malformed += 1
            continue  # skip header or corrupt numeric values
        unit_price_minor = price_to_minor_units(unit_price)
        if unit_price_minor is None:
            malformed += 1
            continue
        print(f"{stock_code}|{description}\t{quantity * unit_price_minor}")
    if malformed:
        print(f"reporter:counter:Mapper,MalformedRows,{malformed}", file=sys.stderr)


if __name__ == "__main__":
    main()
