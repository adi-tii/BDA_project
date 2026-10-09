#!/usr/bin/env python3
"""
Job: Top-Selling Products (total quantity sold per product)
Mapper
  Input : one cleaned transaction per line (tab-separated)
          InvoiceNo, StockCode, Description, Quantity, InvoiceDate, UnitPrice, CustomerID, Country
  Output: <StockCode|Description> TAB <Quantity>
"""
import sys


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
        print(f"{stock_code}|{description}\t{quantity}")
    if malformed:
        print(f"reporter:counter:Mapper,MalformedRows,{malformed}", file=sys.stderr)


if __name__ == "__main__":
    main()
