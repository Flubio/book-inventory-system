# Scanner setup

Nearly all scanners behave as a keyboard (**HID mode**). No driver is needed.

Configure these by scanning the codes in your scanner's manual:

1. **Suffix: Enter (CR).** Required.
2. **EAN-13 enabled.** This is the barcode on books.
3. **Keyboard layout** matching your computer, if digits come out wrong.
4. An EAN-5 price add-on may stay on. It is stripped automatically.

**Test:** scan into a text editor. You should get 13 digits starting with `978` or `979`, then a new line.

**Bluetooth:** pair it as a keyboard. Do not use serial (SPP) mode. On phones this may hide the on-screen keyboard.

## Books that will not scan

- **No barcode, or older than about 1975:** use **New book**. An ISBN-10 printed inside works too.
- **Older mass-market paperbacks** may carry a UPC price barcode, which is not an ISBN. Type the ISBN
  from the copyright page.
- **Unknown to both providers:** the scan page offers **Add manually** with the ISBN filled in.
