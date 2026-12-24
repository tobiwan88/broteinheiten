import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { BlsCatalogEntry } from '../catalog/bls.ts';
import { matchFoodsInOcrText } from '../ml/ocrTextMatcher.ts';

const bls = JSON.parse(readFileSync('static/data/bls4-catalog.json', 'utf8')) as BlsCatalogEntry[];
const names = (text: string) => matchFoodsInOcrText(text, bls).map((food) => food.nameDe);

describe('foods in OCR text, with the full BLS catalog', () => {
  it('does not take a word ending for the food itself', () => {
    expect(names('Unser Brot')).toEqual(['Scheibe Brot']);
  });

  it('finds the food named on the package first', () => {
    expect(names('Frisch gebacken\nDinkelbrot')[0]).toBe('Dinkelbrot');
    expect(names('Vollkornbrot')[0]).toBe('Vollkornbrot');
    expect(names('Apfelsaft naturtrüb')[0]).toBe('Apfelsaft');
  });

  it('does not match on a color alone', () => {
    expect(names('kleine rote Dose')).toEqual([]);
    expect(names('Rote Linsen').join()).not.toContain('Grütze');
  });

  it.each([
    'Mit bester Alpenmilch hergestellt für Kinder',
    'Original Rezept seit 1890',
    'natural taste with real fruit',
    'Zutaten: Mehl, Wasser',
  ])('finds nothing in "%s"', (text) => {
    expect(names(text)).toEqual([]);
  });
});
