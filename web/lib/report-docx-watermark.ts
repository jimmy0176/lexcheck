/**
 * 「非正式版 · 草稿」水印：报告未定稿时导出的 Word 每页都带。
 * 做法：透明 PNG（public/assets/report-brand/watermark-draft.png）以浮动图片放进页眉，
 * 锚定在页面正中、衬于文字下方，所以每一节的页眉都要带上它（节与节之间页眉不继承时会漏）。
 * docx 模块由调用方传入，保证和调用方用的是同一个模块实例（见 CLAUDE.md 关于动态 import 的说明）。
 */
type Docx = typeof import("docx");

const WATERMARK_PX = 560; // 96dpi 下的边长，约 14.8cm，斜放后覆盖页面中部

export async function loadDraftWatermark(): Promise<Uint8Array | null> {
  try {
    if (typeof window === "undefined") {
      const { readFile } = await import("node:fs/promises");
      const path = await import("node:path");
      return new Uint8Array(await readFile(path.join(process.cwd(), "public", "assets", "report-brand", "watermark-draft.png")));
    }
    const res = await fetch("/assets/report-brand/watermark-draft.png");
    if (!res.ok) return null;
    return new Uint8Array(await res.arrayBuffer());
  } catch {
    return null;
  }
}

export function watermarkParagraph(docx: Docx, data: Uint8Array) {
  const { Paragraph, ImageRun, HorizontalPositionRelativeFrom, HorizontalPositionAlign, VerticalPositionRelativeFrom, VerticalPositionAlign, TextWrappingType } = docx;
  return new Paragraph({
    spacing: { before: 0, after: 0 },
    children: [
      new ImageRun({
        type: "png",
        data,
        transformation: { width: WATERMARK_PX, height: WATERMARK_PX },
        floating: {
          horizontalPosition: { relative: HorizontalPositionRelativeFrom.PAGE, align: HorizontalPositionAlign.CENTER },
          verticalPosition: { relative: VerticalPositionRelativeFrom.PAGE, align: VerticalPositionAlign.CENTER },
          behindDocument: true,
          wrap: { type: TextWrappingType.NONE },
        },
      }),
    ],
  });
}
