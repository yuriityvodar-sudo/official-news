import { describe, expect, it } from "vitest";
import { LANGUAGES } from "../src/translator";
import { missingNumbers } from "../src/translator/numbers";

const UK = LANGUAGES.uk.numbers;
const RU = LANGUAGES.ru.numbers;
const ES = LANGUAGES.es.numbers;
const DE = LANGUAGES.de.numbers;

describe("missingNumbers", () => {
  it.each([
    ["Law 5575/2026", "Закон 5575/2026"],
    ["3.5% of GDP", "3,5 % ВВП"],
    ["$1,250,000", "1 250 000 доларів"],
    // The spaces Ukrainian and Russian group thousands with: no-break, thin and narrow
    // no-break, written as codes so no editor can turn them into plain spaces (they were, until 3 Dec 2026).
    ["$1,250,000", "1\u00a0250\u00a0000 доларів"],
    ["$1,250,000", "1\u2009250\u2009000 доларів"],
    ["$1,250,000", "1\u202f250\u202f000 доларів"],
    ["$1,500 per family", "1 500 доларів на родину"],
    ["1.2 billion euros", "1,2 млрд євро"],
    ["$1,234.5 million", "1 234,5 млн доларів"],
    ["R$ 1.234,56", "1 234,56 реала"],
    ["Law 14.133/2021", "Закон 14 133/2021"],
    ["Law 14.133/2021", "Закон 14.133/2021"],
    // An identifier after "№" may keep the English comma: it is a label, not an amount.
    ["Law No. 9,394", "Закону № 9,394"],
    ["Law No. 9,394", "Закону № 9394"],
    ["Law No. 9,394", "Закону № 9.394"],
    ["on 19 November 2026", "19 листопада 2026 року"],
    ["on September 14, 2026", "14 вересня 2026 року"],
    ["Decision 129 on September 14, 2026", "Рішення 129 14 вересня 2026 року"],
    ["dated 15.10.2026", "від 15.10.2026"],
    // A numeric date may name its month.
    ["dated 15.10.2026", "від 15 жовтня 2026 року"],
    ["presented a bill on 14/10/2026", "представила законопроєкт 14 жовтня 2026 року"],
    ["published 2026-10-14", "опубліковано 14 жовтня 2026 року"],
    // 05/10/2026 is 5 October or 10 May.
    ["on 05/10/2026", "5 жовтня 2026 року"],
    ["on 05/10/2026", "10 травня 2026 року"],
    ["the 2026-2027 electoral process", "виборчого процесу 2026–2027 років"],
    ["closes at 11:59pm", "закінчується о 23:59"],
    ["closes at 11:59pm", "закінчується об 11:59 вечора"],
    ["closes at 11:59pm on 5 November 2026", "завершується о 23.59 5 листопада 2026 року"],
    ["at 5 p.m.", "о 17:00"],
    ["closes at 5pm on 23 December 2026", "закінчується о 17.00 23 грудня 2026 року"],
    ["closes at 5pm on 23 December 2026", "закінчується о 17 годині 23 грудня 2026 року"],
    ["at 9:30 AM", "о 9:30"],
    ["3.50 percent", "3,5 відсотка"],
    ["the 21st article", "21-ша стаття"],
    ["COVID-19 rules of the G7", "правила G7 щодо COVID-19"],
    ["in 2026.", "у 2026 році."],
    ["5 ministers in 5 regions", "5 міністрів у 5 регіонах"],
    ["Inflation was 3.5% in 5 regions", "Інфляція становила 3,5 % у 5 регіонах"],
    // Two numbers that only a space separates in the English.
    ["In 2025 1,400 people applied", "У 2025 році заявки подали 1 400 людей"],
    ["no numbers at all", "жодних чисел"],
    // A time with a full stop in the English may take a colon.
    ["from 9 to 16.30 hours", "з 9 до 16:30"],
    ["from 9 to 16.30 hours", "з 9 до 16.30"],
    // An amount in millions for billions, by its full value.
    ["€2.86 billion", "2 860 млн євро"],
    ["the €90 billion loan", "кредит на 90‑млрд‑євро"],
    ["UMNO pays RM50-million fine", "UMNO сплатила штраф у 50 млн ринггітів"],
    ["1,500 million euros", "1,5 млрд євро"],
  ])("finds every number of %j in %j", (english, translation) => {
    expect(missingNumbers(english, translation, UK)).toEqual([]);
  });

  it.each([
    ["closes at 11:59pm on 5 November 2026", "завершается в 23.59 5 ноября 2026 года"],
    ["presented a bill on 14/10/2026", "представила законопроект 14 октября 2026 года"],
    ["$1,500 per family", "1 500 долларов на семью"],
    // As gpt-oss writes Russian thousands, with narrow no-break spaces (answers of 3 Dec 2026).
    ["171,973.00 pesos (MXN)", "171\u202f973 MXN"],
    ["10,000 people and 700,000 refugees", "10\u202f000 человек и 700\u202f000 беженцев"],
    ["from 12,500 to 30,000 taka", "от 12\u202f500 до 30\u202f000\u202fтг"],
  ])("finds every number of %j in the Russian %j", (english, translation) => {
    expect(missingNumbers(english, translation, RU)).toEqual([]);
  });

  it.each([
    ["a dropped year of a bill number", "Law 5575/2026 takes effect", "Закон 5575 набирає чинності", ["2026"]],
    ["a changed date", "closes on 19 November 2026", "закінчується 30 листопада 2026 р.", ["19"]],
    ["a dropped amount", "1.2 billion euros for 300 schools", "1,2 млрд євро для шкіл", ["300"]],
    ["a decimal mark lost", "3.5% of GDP", "35 % ВВП", ["3.5"]],
    ["thousands lost", "500,000 people", "500 людей", ["500,000"]],
    ["thousands in words", "500,000 people", "500 тисяч людей", ["500,000"]],
    ["a wrong time", "at 5 p.m.", "о 15:00", ["5 p.m."]],
    ["a wrong time with a dot", "at 5 p.m.", "о 15.00", ["5 p.m."]],
    // Each number of the translation stands for one number of the English.
    ["a number dropped next to a decimal with its digit", "Inflation was 3.5% in 5 regions", "Інфляція становила 3,5 % у регіонах", ["5"]],
    ["a number dropped next to a grouped number with its digits", "1,500 doctors and 500 nurses", "1 500 лікарів і медсестер", ["500"]],
    ["a number dropped next to a date with its digits", "dated 15.10.2026 for 10 regions", "від 15.10.2026 для регіонів", ["10"]],
    ["a repeated number dropped once", "5 ministers in 5 regions", "5 міністрів у регіонах", ["5"]],
    ["a time dropped next to a day with its digit", "closes at 5pm on 5 November 2026", "завершується 5 листопада 2026 року", ["5pm"]],
    // Ukrainian and Russian read 1,500 as 1.5.
    ["English thousands copied", "$1,500 per family", "1,500 доларів на родину", ["1,500"]],
    ["English thousands copied", "capacity of 2,232 places", "місткість 2,232 місця", ["2,232"]],
    ["English millions copied", "$1,250,000", "1,250,000 доларів", ["1,250,000"]],
    ["a changed day of a numeric date", "dated 15.10.2026", "від 16 жовтня 2026 року", ["15.10.2026"]],
    ["a changed month of a numeric date", "dated 15.10.2026", "від 15 листопада 2026 року", ["15.10.2026"]],
    ["a month that is neither reading of the date", "on 05/10/2026", "5 травня 2026 року", ["05/10/2026"]],
  ])("reports %s", (_, english, translation, missing) => {
    expect(missingNumbers(english, translation, UK)).toEqual(missing);
  });

  it("reports English thousands copied into Russian", () => {
    expect(missingNumbers("$1,500 per family", "1,500 долларов на семью", RU)).toEqual(["1,500"]);
  });

  // Spanish and German: a comma is the decimal mark, a full stop or a space groups thousands.
  it.each([
    ["3.5% of GDP", "3,5 % del PIB"],
    ["$1,250,000", "1.250.000 dólares"],
    ["$1,250,000", "1 250 000 dólares"],
    ["$1,500 per family", "1500 dólares por familia"],
    ["1.2 billion euros", "1,2 mil millones de euros"],
    ["$1,234.5 million", "1.234,5 millones de dólares"],
    ["Law 14.133/2021", "Ley 14.133/2021"],
    ["Law No. 9,394", "Ley n.º 9,394"],
    ["Law No. 9,394", "Ley núm. 9.394"],
    ["on 19 November 2026", "el 19 de noviembre de 2026"],
    ["dated 15.10.2026", "del 15 de octubre de 2026"],
    ["presented a bill on 14/10/2026", "presentó un proyecto de ley el 14/10/2026"],
    ["closes at 11:59pm on 5 November 2026", "cierra a las 23:59 del 5 de noviembre de 2026"],
    ["at 5 p.m.", "a las 17:00"],
    ["at 5 p.m.", "a las 5 de la tarde"],
    ["from 9 to 16.30 hours", "de 9 a 16:30 horas"],
    ["from 9 to 16.30 hours", "de 9 a 16.30 horas"],
    // The usual Spanish form for billions: thousands of millions, or "mil millones".
    ["€2.86 billion", "2.860 millones de euros"],
    ["€90 billion", "90.000 millones de euros"],
    ["€1.2 billion", "1.200 millones de euros"],
    ["€2.86 billion", "2,86 mil millones de euros"],
    ["1.5 million people", "1.500.000 personas"],
    // Short and hyphenated scale words (and "m" that may be metres).
    ["Govt approves 45m euros", "El Gobierno aprueba 45 millones de euros"],
    ["$5.9M in assets", "5,9 millones de dólares en activos"],
    ["a RM50-million fine", "una multa de 50 millones de RM"],
    ["£1tn of debt", "1 billón de libras de deuda"],
    ["a 100m sprint", "una carrera de 100 m"],
    ["$6.3bn", "6.300 millones de dólares"],
  ])("finds every number of %j in the Spanish %j", (english, translation) => {
    expect(missingNumbers(english, translation, ES)).toEqual([]);
  });

  it.each([
    ["3.5% of GDP", "3,5 % des BIP"],
    ["$1,500 per family", "1.500 Dollar pro Familie"],
    ["$1,250,000", "1 250 000 Dollar"],
    ["closes at 5pm on 23 December 2026", "endet am 23. Dezember 2026 um 17.00 Uhr"],
    ["closes at 5pm on 23 December 2026", "endet am 23. Dezember 2026 um 17 Uhr"],
    ["closes at 11:59pm", "endet um 23.59 Uhr"],
    ["Law No. 9,394", "Gesetz Nr. 9,394"],
    ["Law No. 9,394", "Gesetz Nr. 9.394"],
    ["dated 15.10.2026", "vom 15.10.2026"],
    ["dated 01.03.2027", "vom 1. März 2027"],
    ["published 2026-10-14", "veröffentlicht am 14. Oktober 2026"],
    ["from 9 to 16.30 hours", "von 9 bis 16:30 Uhr"],
    ["€2.86 billion", "2,86 Milliarden Euro"],
    ["€2.86 billion", "2.860 Millionen Euro"],
  ])("finds every number of %j in the German %j", (english, translation) => {
    expect(missingNumbers(english, translation, DE)).toEqual([]);
  });

  it.each([
    ["English thousands copied", "$1,500 per family", "1,500 Dollar pro Familie", DE, ["1,500"]],
    ["an English decimal point copied", "3.5% of GDP", "3.5 % des BIP", DE, ["3.5"]],
    ["an English decimal point copied", "3.5% of GDP", "3.5 % del PIB", ES, ["3.5"]],
    ["a thousands point read as a decimal", "1.5 million euros", "1.500 Millionen Euro", DE, ["1.5"]],
    ["a dropped amount", "1.2 billion euros for 300 schools", "1,2 mil millones de euros para escuelas", ES, ["300"]],
    ["a changed month", "dated 15.10.2026", "del 15 de noviembre de 2026", ES, ["15.10.2026"]],
    ["a wrong time", "at 5 p.m.", "um 15.00 Uhr", DE, ["5 p.m."]],
    ["a wrong time with a colon", "from 9 to 16.30 hours", "de 9 a 16:40 horas", ES, ["16.30"]],
    ["an amount a thousand times too large", "€2.86 billion", "2.860 mil millones de euros", ES, ["2.86"]],
    ["a changed amount in millions", "€2.86 billion", "2.680 millones de euros", ES, ["2.86"]],
    // The scale word is checked too (8 Dec 2026: "5,2 millon euros" went out for €5.2 billion).
    ["millions for billions", "€5.2 billion", "5,2 millones de euros", ES, ["5.2"]],
    ["a scale word the language does not have", "€5.2 billion", "5,2 millon euros", ES, ["5.2"]],
    ["a Spanish billón (a million millions) for a billion", "€5.2 billion", "5,2 billones de euros", ES, ["5.2"]],
    ["millions for billions", "€5.2 billion", "5,2 млн євро", UK, ["5.2"]],
    ["billions for millions", "300 million people", "300 миллиардов человек", RU, ["300"]],
    ["the scale word dropped", "€5.2 billion", "5,2 Euro", DE, ["5.2"]],
    ["millions for billions", "€5.2 billion", "5,2 Millionen Euro", DE, ["5.2"]],
    ["millions for a short billion", "$6.3bn", "6,3 millones de dólares", ES, ["6.3"]],
    ["millions for a hyphenated billion", "a RM50-billion fine", "una multa de 50 millones de RM", ES, ["50"]],
  ])("reports %s", (_, english, translation, style, missing) => {
    expect(missingNumbers(english, translation, style)).toEqual(missing);
  });
});
