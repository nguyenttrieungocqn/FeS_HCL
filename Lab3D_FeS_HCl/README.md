# Phòng thí nghiệm 3D · FeS + HCl

Chạy `python -m http.server 8000` từ thư mục dự án rồi mở [http://localhost:8000](http://localhost:8000) trên trình duyệt hỗ trợ WebGL. Có thể dùng **Open with Live Server** trong VS Code. Three.js và OrbitControls đi kèm dự án. Không cần npm, build hay CDN.

## Cấu trúc

| File | Trách nhiệm |
| --- | --- |
| `index.html`, `css/style.css` | Giao diện tiếng Việt, giữ bố cục responsive của bản gốc |
| `js/chemistry.js` | Stoichiometry, động học, đo khí, đọc CSV và sai số |
| `js/scene.js` | Bình phản ứng, ống dẫn, ống tiêm, vật liệu và hạt |
| `js/chart.js` | Đồ thị canvas và chú giải |
| `js/main.js` | Điều phối giao diện, đồng hồ mô phỏng và vòng đời CSV |
| `data/mau_du_lieu_thuc_nghiem.csv` | Tiêu đề CSV mẫu |
| `vendor/` | Three.js r160, OrbitControls và giấy phép MIT |

Dựa trên [repository CaCO₃–HCl](https://github.com/nguyenttrieungocqn/mo-phong-dong-hoc-caco3-hcl-3d), commit `15fad21`.

## Mô hình

Phản ứng `FeS + 2HCl → FeCl₂ + H₂S↑`. Với 1,76 g FeS (0,02 mol) và 100 mL HCl, FeS là chất giới hạn ở cả năm mức nồng độ. Khi phản ứng hoàn tất, tạo 0,02 mol FeCl₂ (2,535 g theo khối lượng mol FeCl₂ khan) và 0,02 mol H₂S. Thể tích tối đa lý thuyết là 495,8 mL ở 25 °C, 1 bar hoặc 448,0 mL ở 0 °C, 1 atm. Việc chọn điều kiện quy đổi chỉ đổi các thể tích và tốc độ theo đơn vị mL/s.

Với mức phản ứng `x` tính bằng mol và bán kính tương đối `r`, mô hình dùng `Ct = C0 − 2x/0,1`, `r = (1 − x/0,02)^(1/3)` và `dx/dt = k·Ct^n·S0·r²`. Diện tích ban đầu hiệu dụng `S0` chuẩn hóa theo cỡ hạt 2 mm và biến thiên nghịch với đường kính. Chương trình tích phân RK4 theo `u = 1 − r`, dùng `dt/du = 3·0,02/(k·Ct^n·S0)`. Thể tích tiến về plateau với độ dốc về 0, và FeS biến mất khi `u = 1`.

Mô hình thu khí dùng `V_tan(t) = min(V_lý_thuyết(t) · H_thu, dung lượng giữ khí)`. Mặc định `k = 0,005`, `n = 1`, `H_thu = 0,86`, dung lượng giữ khí 125 mL quy đổi ở 25 °C, 1 bar. Đây là các tham số minh họa. Dung lượng hiệu dụng biểu diễn lượng khí giữ lại trong mô hình, không phải độ tan cân bằng đo được. Cùng tham số hiệu chỉnh, mọi nồng độ có cùng plateau. Mặc định plateau là 301,388 mL ở 25 °C, 1 bar. `t_lag` là mốc lượng khí có thể thu vượt ngưỡng giữ khí, còn `t_95` và `t_99` tính theo chuyển hóa FeS. Khi plateau bằng 0, giao diện báo không thu được khí.

## CSV thực nghiệm

Cột một là thời gian (s), cột hai là thể tích H₂S đo được (mL). Dùng dấu phẩy, chấm phẩy hoặc tab giữa hai cột. Ví dụ `2;125,5` và `2,"125,5"` đều hợp lệ. Các dòng trắng, tiêu đề và dòng thiếu cặp số hữu hạn không âm được bỏ qua. Sau khi giữ bản ghi hợp lệ cuối cùng tại từng mốc trùng, chương trình sắp xếp theo thời gian.

Nạp tệp mới, bấm **Xóa CSV** hoặc **Làm mới** sẽ loại dữ liệu CSV cũ. CSV được so với đường mô phỏng của nồng độ đang chọn. Các mốc nằm sau thời điểm hoàn thành dùng giá trị plateau. MAPE bỏ qua mốc có thể tích thực nghiệm bằng 0 hoặc tỷ lệ vượt miền số hữu hạn. MAE và sai số lớn nhất vẫn dùng những mốc này. **Xuất CSV mô phỏng** tải toàn bộ đường dự báo đang chọn, kể cả khi mô phỏng còn ở thời điểm 0.

H₂S có độc tính cao. Mùi có thể mất đi khi tiếp xúc. [CDC/NIOSH](https://www.cdc.gov/niosh/npg/npgd0337.html)
