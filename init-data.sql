-- Початкові довідники для медичної системи.
-- Цей файл можна запускати після schema.sql, але сервер також додає ці дані автоматично.

INSERT INTO roles (name, description) VALUES
  ('admin', 'Адміністратор системи'),
  ('doctor', 'Лікар'),
  ('registrar', 'Реєстратор'),
  ('user', 'Користувач')
ON CONFLICT (name) DO UPDATE SET description = EXCLUDED.description;

INSERT INTO specializations (name, description)
SELECT name, description
FROM (VALUES
  ('Терапевт', 'Загальна консультація та первинний огляд'),
  ('Кардіолог', 'Діагностика серцево-судинної системи'),
  ('Гінеколог', 'Консультації та профілактичні огляди'),
  ('Дерматолог', 'Діагностика і лікування захворювань шкіри'),
  ('Лікар УЗД', 'Ультразвукова діагностика')
) AS data(name, description)
WHERE NOT EXISTS (
  SELECT 1 FROM specializations WHERE specializations.name = data.name
);

INSERT INTO procedure_categories (name)
SELECT name
FROM (VALUES
  ('Консультації'),
  ('Обстеження'),
  ('Процедури'),
  ('Лабораторні дослідження')
) AS data(name)
WHERE NOT EXISTS (
  SELECT 1 FROM procedure_categories WHERE procedure_categories.name = data.name
);

INSERT INTO document_types (name, description)
SELECT name, description
FROM (VALUES
  ('Аналіз', 'Результат лабораторного дослідження'),
  ('Зображення', 'Фото, скан або медичне зображення'),
  ('Висновок', 'Медичний висновок або рекомендації')
) AS data(name, description)
WHERE NOT EXISTS (
  SELECT 1 FROM document_types WHERE document_types.name = data.name
);

INSERT INTO diagnoses (code, name, description) VALUES
  ('Z00', 'Загальний медичний огляд', 'Профілактичний огляд пацієнта'),
  ('J06', 'Гостра інфекція верхніх дихальних шляхів', 'Поширений діагноз для первинного прийому'),
  ('K29', 'Гастрит', 'Захворювання шлунку'),
  ('M54', 'Біль у спині', 'Скарги опорно-рухового апарату')
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description;
