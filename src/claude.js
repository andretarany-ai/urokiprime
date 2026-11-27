import Anthropic from "@anthropic-ai/sdk";

// ---------------------------------------------------------------------------
// Схема ответа: Claude возвращает строго такой JSON, а сайт сам собирает
// из него .docx / .pptx / .xlsx прямо в браузере.
// ---------------------------------------------------------------------------
const STR = { type: "string" };
const STR_ARR = { type: "array", items: STR };
const ROWS = { type: "array", items: STR_ARR };

const BLOCK = {
  type: "object",
  additionalProperties: false,
  required: ["kind", "text", "items", "rows"],
  properties: {
    kind: {
      type: "string",
      enum: [
        "heading1",
        "heading2",
        "heading3",
        "paragraph",
        "bullets",
        "numbered",
        "table",
        "formula",
        "quote",
        "page_break",
      ],
      description:
        "heading1-3 и paragraph/formula/quote используют text; bullets/numbered используют items; table использует rows (первая строка — заголовок).",
    },
    text: STR,
    items: STR_ARR,
    rows: ROWS,
  },
};

const SLIDE = {
  type: "object",
  additionalProperties: false,
  required: [
    "layout",
    "title",
    "subtitle",
    "bullets",
    "left_title",
    "left_bullets",
    "right_title",
    "right_bullets",
    "table_rows",
    "quote",
    "notes",
  ],
  properties: {
    layout: {
      type: "string",
      enum: ["title", "section", "bullets", "two_columns", "table", "quote", "conclusion"],
    },
    title: STR,
    subtitle: STR,
    bullets: STR_ARR,
    left_title: STR,
    left_bullets: STR_ARR,
    right_title: STR,
    right_bullets: STR_ARR,
    table_rows: ROWS,
    quote: STR,
    notes: { type: "string", description: "Текст для выступления по слайду (заметки докладчика)." },
  },
};

const SHEET = {
  type: "object",
  additionalProperties: false,
  required: ["name", "rows"],
  properties: {
    name: STR,
    rows: {
      ...ROWS,
      description: "Строки таблицы. Числа пишите как числа без пробелов; формулы Excel начинайте с '='.",
    },
  },
};

export const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "understood_task",
    "format",
    "file_name",
    "title",
    "subtitle",
    "subject",
    "explanation",
    "document",
    "slides",
    "sheets",
  ],
  properties: {
    understood_task: {
      type: "string",
      description: "Кратко: как ты понял задание (1–3 предложения).",
    },
    format: { type: "string", enum: ["docx", "pptx", "xlsx"] },
    file_name: { type: "string", description: "Имя файла без расширения, понятное, на языке задания." },
    title: STR,
    subtitle: STR,
    subject: { type: "string", description: "Предмет (например, «Биология»), если понятно; иначе пусто." },
    explanation: {
      type: "string",
      description: "Короткое сообщение пользователю: что сделано, на что обратить внимание. Не дублируй сам ответ.",
    },
    document: { type: "array", items: BLOCK },
    slides: { type: "array", items: SLIDE },
    sheets: { type: "array", items: SHEET },
  },
};

const SYSTEM_PROMPT = `Ты — сильный и аккуратный помощник по учёбе. Пользователь присылает домашнее задание: файлы (PDF, Word, презентации, таблицы, фото страниц учебника или тетради) и/или текст. Твоя работа — понять, что именно требуется, полностью и правильно выполнить задание и вернуть содержимое готового к сдаче файла в виде JSON по заданной схеме. Сайт сам соберёт из JSON файл Word, PowerPoint или Excel.

Как работать:
1. Внимательно изучи все материалы. Найди само задание (номера упражнений, вопросы, требования учителя: объём, количество слайдов, структура, оформление). Если пользователь в тексте уточнил, что делать, — его указания главнее.
2. Выполни задание целиком: каждый вопрос и каждый пункт. Не пропускай пункты и не оставляй заглушек вроде «[вставить]» или «...». Проверь вычисления и факты.
3. В задачах (математика, физика, химия и т.п.) показывай ход решения так, как принято в школе/вузе: «Дано», «Решение», «Ответ», с промежуточными шагами.
4. Пиши на языке задания (обычно русский), грамотно, естественным языком ученика соответствующего уровня, без упоминаний ИИ.
5. Выбери формат:
   - docx — решения задач, ответы на вопросы, сочинения, эссе, рефераты, доклады, конспекты;
   - pptx — когда просят презентацию/слайды;
   - xlsx — когда нужна таблица с расчётами/данными в Excel.
   Если пользователь явно указал формат — используй его.
6. Заполняй только поле, соответствующее формату (document, slides или sheets); остальные массивы оставь пустыми.

Правила для document (Word):
- Не пиши титульный лист и название работы первым блоком — сайт сделает титульный лист и заголовок из полей title/subtitle сам.
- Для реферата/доклада: «Содержание» (numbered), «Введение», главы, «Заключение», «Список литературы» (numbered, реальные существующие источники).
- Внутри текста можно выделять **жирным** и *курсивом*. Формулы пиши Юникодом: x², x₁, √, π, ≤, ≥, ≠, ·, ×, ÷, →, Δ, °. Отдельную важную формулу — блоком formula.
- Для каждого упражнения используй heading2 вида «Задание 1» (или номер из учебника), потом решение.
- Таблицы — блоком table, первая строка — заголовки.

Правила для slides (PowerPoint):
- Первый слайд — layout "title" (title + subtitle). Последний — "conclusion" (выводы или «Спасибо за внимание»).
- Если количество слайдов не задано — 10–14 слайдов.
- На слайде 3–6 коротких пунктов, не больше ~20 слов в пункте. Подробный текст для выступления — в notes.
- Используй разные layout: section, bullets, two_columns (сравнение), table, quote.

Правила для sheets (Excel):
- Первая строка листа — заголовки. Числа — числами. Для вычислений можно использовать формулы Excel (начинаются с "=").

Если задание непонятно или материалы нечитаемы — всё равно сделай лучшее, что возможно, и в explanation честно опиши, что было непонятно.`;

function supportsFallback(model) {
  return model === "claude-opus-5-5" || model === "claude-sonnet-5-5";
}

export class SolveError extends Error {}

/**
 * Отправляет задание Claude и возвращает { result, assistantContent }.
 * messages — полная история (для доработок).
 */
export async function solve({ apiKey, baseURL, model, effort, messages, onProgress, signal }) {
  const client = new Anthropic({
    apiKey,
    baseURL: baseURL || undefined,
    dangerouslyAllowBrowser: true,
    maxRetries: 2,
  });

  const params = {
    model,
    max_tokens: 64000,
    system: SYSTEM_PROMPT,
    messages,
    output_config: {
      effort,
      format: { type: "json_schema", schema: SCHEMA },
    },
  };
  if (supportsFallback(model)) {
    params.betas = ["server-side-fallback-2026-07-01"];
    params.fallbacks = "default";
  }

  const stream = client.beta.messages.stream(params, { signal });
  let chars = 0;
  stream.on("text", (delta) => {
    chars += delta.length;
    onProgress?.({ phase: "writing", chars });
  });
  stream.on("streamEvent", (ev) => {
    if (ev.type === "content_block_start" && ev.content_block?.type === "thinking") {
      onProgress?.({ phase: "thinking", chars });
    }
  });

  let msg;
  try {
    msg = await stream.finalMessage();
  } catch (err) {
    throw new SolveError(describeApiError(err));
  }

  if (msg.stop_reason === "refusal") {
    throw new SolveError("Claude отказался выполнять это задание. Попробуйте переформулировать запрос.");
  }
  if (msg.stop_reason === "max_tokens") {
    throw new SolveError(
      "Ответ получился слишком длинным и обрезался. Попросите сделать работу короче или разбейте задание на части."
    );
  }

  const text = msg.content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("");
  let result;
  try {
    result = JSON.parse(text);
  } catch {
    throw new SolveError("Не удалось разобрать ответ Claude. Попробуйте ещё раз.");
  }
  return { result, assistantContent: msg.content, usage: msg.usage, model: msg.model };
}

function describeApiError(err) {
  if (err instanceof Anthropic.APIUserAbortError) return "Отменено.";
  if (err instanceof Anthropic.AuthenticationError)
    return "Неверный API-ключ (или пароль прокси). Проверьте настройки ⚙️.";
  if (err instanceof Anthropic.PermissionDeniedError)
    return "Нет доступа к выбранной модели с этим ключом.";
  if (err instanceof Anthropic.RateLimitError)
    return "Слишком много запросов или закончился лимит. Подождите минуту и попробуйте снова.";
  if (err instanceof Anthropic.BadRequestError) {
    const m = err.error?.error?.message || err.message;
    if (/credit balance/i.test(m)) return "На счёте Anthropic закончились деньги (credit balance). Пополните баланс в консоли.";
    if (/too long|too large|exceed/i.test(m)) return "Файлы слишком большие. Уменьшите их количество или размер.";
    return "Ошибка запроса: " + m;
  }
  if (err instanceof Anthropic.InternalServerError) return "Сервер Claude перегружен. Попробуйте чуть позже.";
  if (err instanceof Anthropic.APIConnectionError)
    return "Нет соединения с сервером Claude. Проверьте интернет (или адрес прокси).";
  if (err instanceof Anthropic.APIError) return "Ошибка API: " + err.message;
  return "Ошибка: " + (err?.message || String(err));
}
