import { describe, expect, it } from 'vitest'

import MultiPicker, {
  splitMultiValues,
  joinMultiValues,
  matchMultiOptions,
} from '../../src/components/wardrobe/MultiPicker.jsx'

// (v3.1.16) Mùa/dịp chọn được nhiều giá trị, lưu dạng chuỗi nối dấu phẩy;
// AI điền tự do: lấy tất cả mục khớp thay vì chỉ phần tử đầu.
describe('MultiPicker — mùa/dịp nhiều giá trị', () => {
  it('split/join: chuỗi nối dấu phẩy ↔ mảng; join bỏ khoảng trắng và trùng lặp', () => {
    expect(splitMultiValues('Thu, Đông')).toEqual(['Thu', 'Đông'])
    expect(splitMultiValues('  Du lịch ,Tiệc tối ')).toEqual(['Du lịch', 'Tiệc tối'])
    expect(splitMultiValues('')).toEqual([])
    expect(splitMultiValues(null)).toEqual([])
    expect(joinMultiValues(['Thu', 'Đông', 'Thu'])).toBe('Thu, Đông')
    expect(joinMultiValues(['  Du lịch ', 'Tiệc tối', 'Du lịch'])).toBe('Du lịch, Tiệc tối')
    expect(joinMultiValues([])).toBe('')
  })

  it('matchMultiOptions: AI trả mảng gợi ý → lấy tất cả mục khớp', () => {
    const seasons = ['Xuân', 'Hè', 'Thu', 'Đông']
    expect(matchMultiOptions(['Thu', 'Đông'], seasons)).toEqual(['Thu', 'Đông'])
    expect(matchMultiOptions(['mùa thu', 'mùa đông'], seasons)).toEqual(['Thu', 'Đông'])
    expect(matchMultiOptions('Thu, Đông', seasons)).toEqual(['Thu', 'Đông'])
    expect(matchMultiOptions([], seasons)).toEqual([])
    expect(matchMultiOptions(null, seasons)).toEqual([])
  })

  it('matchMultiOptions: dịp đi du lịch + đi tiệc đều khớp', () => {
    const occasions = ['Công sở', 'Hẹn hò', 'Dạo phố', 'Thể thao', 'Đi biển', 'Tiệc tối', 'Ở nhà', 'Du lịch', 'Lễ tân', 'Khác']
    expect(matchMultiOptions(['Du lịch', 'Tiệc tối'], occasions)).toEqual(['Tiệc tối', 'Du lịch'])
    expect(matchMultiOptions(['đi du lịch', 'đi tiệc'], occasions)).toEqual(['Tiệc tối', 'Du lịch'])
  })

  it('matchMultiOptions: giá trị ngoài danh sách thì không ép vào danh sách', () => {
    expect(matchMultiOptions(['Lễ cưới'], ['Công sở', 'Hẹn hò'])).toEqual([])
  })

  it('MultiPicker là component hợp lệ', () => {
    expect(typeof MultiPicker).toBe('function')
  })
})
