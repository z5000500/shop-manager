import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readCsv, readXlsx, unzip, xlsx, zip } from './xlsx'

describe('Excel files without a library', () => {
  it('zips and unzips', () => {
    const files = [
      { name: 'a.txt', data: Buffer.from('مرحبا '.repeat(500), 'utf8') },
      { name: 'dir/b.bin', data: Buffer.from([0, 1, 2, 3, 255]) }
    ]
    const back = unzip(zip(files))
    expect([...back.keys()]).toEqual(['a.txt', 'dir/b.bin'])
    expect(back.get('a.txt')!.equals(files[0].data)).toBe(true)
    expect(back.get('dir/b.bin')!.equals(files[1].data)).toBe(true)
  })

  it('writes a sheet that reads back cell for cell', () => {
    const file = xlsx({
      title: 'المبيعات حسب المنتج',
      subtitle: 'بقالة النور · آخر 30 يومًا',
      rtl: true,
      columns: [{ label: 'المنتج' }, { label: 'الكمية' }, { label: 'القيمة', money: true }],
      rows: [
        ['حليب <طازج> & "كامل"', 12, 78.5],
        ['خبز', 3.5, 10],
        ['بدون قيمة', null, 0]
      ],
      footer: ['الإجمالي', null, 88.5]
    })
    // kept beside the tests' other temporary files so it can be opened in Excel by hand
    const dir = join(tmpdir(), 'shop-xlsx')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'sample.xlsx'), file)
    const rows = readXlsx(file)
    expect(rows[0]).toEqual(['المبيعات حسب المنتج'])
    expect(rows[1]).toEqual(['بقالة النور · آخر 30 يومًا'])
    expect(rows[2]).toEqual(['المنتج', 'الكمية', 'القيمة'])
    expect(rows[3]).toEqual(['حليب <طازج> & "كامل"', '12', '78.5'])
    expect(rows[4]).toEqual(['خبز', '3.5', '10'])
    expect(rows[5]).toEqual(['بدون قيمة', '', '0'])
    expect(rows[6]).toEqual(['الإجمالي', '', '88.5'])
    const sheet = unzip(file).get('xl/worksheets/sheet1.xml')!.toString('utf8')
    expect(sheet).toContain('rightToLeft="1"')
  })

  it('reads a csv with quotes, semicolons and a byte-order mark', () => {
    expect(readCsv('﻿الاسم,الباركود,السعر\r\n"حليب, كامل",6281000000011,6.50\r\n\r\nخبز,,1.00\n')).toEqual([
      ['الاسم', 'الباركود', 'السعر'],
      ['حليب, كامل', '6281000000011', '6.50'],
      ['خبز', '', '1.00']
    ])
    expect(readCsv('a;b\n"x ""y""";2')).toEqual([
      ['a', 'b'],
      ['x "y"', '2']
    ])
  })
})
