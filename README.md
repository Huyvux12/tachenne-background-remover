# Tachenne Background Remover

Web tĩnh chạy local trong trình duyệt để xóa nền MP4 ngắn và xuất WebM alpha.

## Chạy thử

```bash
npm install
npm run dev
```

## Lưu ý

- Video không được upload lên server, nhưng model AI và FFmpeg core có thể được tải từ CDN khi chạy lần đầu.
- Bản v1 xử lý tối đa đoạn đầu 60 giây và scale xuống 1280x720.
- `@imgly/background-removal` dùng giấy phép AGPL cho bản miễn phí; nếu phát hành thương mại/closed-source cần kiểm tra license riêng.
- WebM alpha phù hợp Chrome/Edge/OBS/web overlay hơn là mọi phần mềm dựng phim.
