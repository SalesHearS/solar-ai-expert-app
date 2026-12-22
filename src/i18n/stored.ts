/**
 * Display-time translation of text that the engine and the service store in English
 * (engine issues, option explanations, approval reasons, activity log lines, notifications).
 * Stored records and hashed quote snapshots stay in English so hashes and audits never change;
 * only what a person reads is translated. Unknown text is shown unchanged.
 */
import { getLocale } from './index';

const TIER_VI: Record<string, string> = { economy: 'Tiết kiệm', balanced: 'Cân bằng', premium: 'Tối đa' };
const STATUS_VI: Record<string, string> = {
  new: 'Mới', qualified: 'Đủ điều kiện', surveyed: 'Đã khảo sát', quoted: 'Đã báo giá', negotiating: 'Đang đàm phán',
  won: 'Thắng', lost: 'Mất', disqualified: 'Loại',
};
const STATE_VI: Record<string, string> = { VERIFIED: 'ĐÃ XÁC MINH', UNVERIFIED: 'CHƯA XÁC MINH', DEMO: 'DEMO', BLOCKED_REAL_DATA: 'THIẾU DỮ LIỆU THẬT' };
const tier = (s = ''): string => TIER_VI[s.toLowerCase()] ?? s;
const status = (s = ''): string => STATUS_VI[s] ?? s;
const state = (s = ''): string => STATE_VI[s] ?? s;

type Rule = readonly [RegExp, (m: RegExpMatchArray) => string];

/** Order matters only where two patterns could match the same text; every pattern is anchored. */
const RULES: readonly Rule[] = [
  // ── Engine: option objectives and explanations
  [/^Shortest simple payback within budget$/, () => 'Hoàn vốn nhanh nhất trong ngân sách'],
  [/^Most on-site use among designs within 10% of the best NPV$/, () => 'Dùng tại chỗ nhiều nhất trong các thiết kế có NPV cách tốt nhất không quá 10%'],
  [/^Largest roof-fitting system; battery for a backup objective or a measured saving$/, () => 'Hệ lớn nhất vừa mái; có pin khi cần dự phòng hoặc khi số liệu đo cho thấy pin có lời'],
  [/^Blocked: resolve the errors listed before options can be generated\.$/, () => 'Đang bị chặn: sửa các lỗi ở trên rồi mới tính được phương án.'],
  [/^Within the stated budget of (.+)\.$/, (m) => `Nằm trong ngân sách ${m[1]}.`],
  [/^No budget stated; chosen across all valid designs\.$/, () => 'Khách chưa nêu ngân sách; chọn trong mọi thiết kế hợp lệ.'],
  [/^No valid design fits the budget of (.+); showing the lowest-cost valid design instead\.$/, (m) => `Không thiết kế hợp lệ nào vừa ngân sách ${m[1]}; hiển thị thiết kế hợp lệ rẻ nhất.`],
  [/^Savings do not recover the investment within the analysis period\.$/, () => 'Tiền tiết kiệm không đủ hoàn vốn trong thời gian phân tích.'],
  [/^Among (\d+) design\(s\) with NPV of at least (.+) \(90% of the best, (.+)\), this one covers the most of the annual load on site \((.+)\)\.$/,
    (m) => `Trong ${m[1]} thiết kế có NPV từ ${m[2]} trở lên (90% mức tốt nhất ${m[3]}), thiết kế này tự đáp ứng được nhiều nhu cầu điện cả năm nhất (${m[4]}).`],
  [/^NPV at a (.+)% discount rate over (\d+) years; exported energy earns nothing, so capacity beyond on-site use lowers NPV\.$/,
    (m) => `NPV tính với lãi suất chiết khấu ${m[1]}% trong ${m[2]} năm; điện phát lên lưới không được tính tiền, nên công suất vượt nhu cầu dùng tại chỗ làm giảm NPV.`],
  [/^No design has a positive NPV under these assumptions; showing the design with the least negative NPV\.$/, () => 'Không thiết kế nào có NPV dương với các giả định này; hiển thị thiết kế có NPV âm ít nhất.'],
  [/^On-site use is (\w+) \(no measured interval load\), so the self-use weighting is indicative\.$/,
    (m) => `Tỉ lệ dùng tại chỗ ${state(m[1])} (chưa có số liệu phụ tải theo giờ), nên chỉ mang tính tham khảo.`],
  [/^Uses the full measured roof capacity that passes the preliminary electrical checks\.$/, () => 'Dùng hết diện tích mái đã đo và đạt kiểm tra điện sơ bộ.'],
  [/^Adds (\d+) × (.+) kWh battery to carry (.+) kW of critical load for (.+) h from a (.+)% reserve \(sizing screen only\)\.$/,
    (m) => `Thêm ${m[1]} × pin ${m[2]} kWh để cấp ${m[3]} kW phụ tải quan trọng trong ${m[4]} giờ, giữ dự phòng ${m[5]}% (chỉ là tính sơ bộ).`],
  [/^Hourly SOC simulation: the battery also shifts (.+) kWh\/yr to the evening, worth (.+) in year 1 \((.+)\)\.$/,
    (m) => `Mô phỏng theo giờ: pin còn chuyển ${m[1]} kWh/năm sang buổi tối, tương đương ${m[2]} năm đầu (${(m[3] ?? '').replace(/^(\w+)/, (s) => state(s)).replace(': synthetic hourly shapes, no interval data', ': dạng phụ tải giả định, chưa có số liệu theo giờ')}).`],
  [/^Backup was requested but the battery could not be sized or simulated; battery not proposed\.$/, () => 'Khách cần dự phòng nhưng chưa tính được pin; chưa đề xuất pin.'],
  [/^Backup was requested but critical load, backup hours or an approved, priced battery is missing; battery not proposed\.$/, () => 'Khách cần dự phòng nhưng còn thiếu tải cần dự phòng, số giờ dự phòng hoặc pin đã duyệt có giá; chưa đề xuất pin.'],
  [/^Measured interval load shows a battery pays: (\d+) × (.+) kWh adds (.+) of NPV \(year-1 battery savings (.+)\)\.$/,
    (m) => `Số liệu phụ tải đo được cho thấy pin có lời: ${m[1]} × ${m[2]} kWh tăng NPV thêm ${m[3]} (tiết kiệm nhờ pin năm đầu ${m[4]}).`],
  [/^Interval data shows a battery would not pay for itself here, so none is proposed\.$/, () => 'Số liệu theo giờ cho thấy pin không tự hoàn vốn ở đây, nên không đề xuất.'],
  [/^No approved, priced battery in the catalog, so none is proposed\.$/, () => 'Danh mục chưa có pin đã duyệt và có giá, nên không đề xuất.'],
  [/^No backup objective and no measured interval load, so a battery's saving cannot be shown; none is proposed\.$/, () => 'Khách không cần dự phòng và chưa có phụ tải đo theo giờ, nên chưa chứng minh được pin có lời; không đề xuất pin.'],
  [/^Zero-export site: (.+) kWh\/yr of surplus is curtailed\.$/, (m) => `Công trình không phát lên lưới: ${m[1]} kWh/năm điện dư bị cắt.`],
  [/^Export limited to (.+) kW at the connection point\.$/, (m) => `Giới hạn phát lên lưới ${m[1]} kW tại điểm đấu nối.`],
  [/^Customer wants room to expand: the full roof is used now, so later expansion needs another roof area\.$/, () => 'Khách muốn mở rộng sau: phương án này đã dùng hết mái, nên mở rộng sẽ cần thêm mái khác.'],
  [/^Same design as Economy: it is both the fastest payback and the highest NPV\.$/, () => 'Trùng thiết kế với Tiết kiệm: vừa hoàn vốn nhanh nhất vừa có NPV cao nhất.'],
  [/^Same design as Balanced: the roof limits the system size\.$/, () => 'Trùng thiết kế với Cân bằng: diện tích mái giới hạn công suất.'],

  [/^Mounting: (galvanised steel frame|flush on the existing roof)(, with the raised-frame \/ high-wind safety option)?\. Installation is priced from the company's installation price list once the CFO confirms it\.$/, (m) => `Cách lắp: ${m[1] === 'galvanised steel frame' ? 'khung sắt mạ kẽm' : 'áp mái'}${m[2] ? ', có phương án an toàn khi nâng giàn cao, nơi gió lớn' : ''}. Chi phí lắp đặt tính theo bảng giá thi công của công ty sau khi CFO xác nhận.`],
  [/^DEMO synthetic yield – not PVGIS$/, () => 'Sản lượng mẫu DEMO – không phải số liệu nắng thật'],
  [/^NASA POWER monthly climatology .*Model estimate: check against PVGIS before signing\.$/, () => 'Sản lượng ước tính từ số liệu nắng nhiều năm của NASA tại vị trí công trình, đã trừ hao hụt hệ thống và nhiệt độ. Là số ước tính cho báo giá sơ bộ; kỹ sư kiểm tra lại trước khi ký hợp đồng.'],
  [/^PVGIS PVcalc from the cached ([\d.]+)° grid: point ([\d.,]+) \((\d+) km away\), tilt and azimuth interpolated; (\d+)% system loss\.$/, (m) => `Số liệu nắng PVGIS của Ủy ban châu Âu (tải sẵn), điểm gần nhất cách ${m[3]} km, tính theo độ nghiêng và hướng mái; tổn thất hệ thống ${m[4]}%.`],

  // ── Engine: missing data
  [/^Electricity bill \(at least 1, 12 recommended\)$/, () => 'Hóa đơn điện (ít nhất 1, nên có 12)'],
  [/^Approved module datasheets$/, () => 'Datasheet tấm pin đã duyệt'],
  [/^Approved inverter datasheets$/, () => 'Datasheet biến tần đã duyệt'],
  [/^PV yield for (.+)$/, (m) => `Sản lượng điện mặt trời cho ${m[1]}`],
  [/^Hourly\/15-minute load data \(self-consumption is a scenario until provided\)$/, () => 'Số liệu phụ tải theo giờ hoặc 15 phút (tỉ lệ dùng tại chỗ chỉ là giả định cho đến khi có)'],

  // ── Engine and survey issues
  [/^Azimuth must be a whole number between 0° and 359° \(0=N, 90=E, 180=S, 270=W\)\.$/, () => 'Hướng phải là số nguyên từ 0° đến 359° (0=Bắc, 90=Đông, 180=Nam, 270=Tây).'],
  [/^Tilt must be between 0° and 90°\.$/, () => 'Độ nghiêng phải từ 0° đến 90°.'],
  [/^Shading loss must be between 0 and 1 \(exclusive\)\.$/, () => 'Tổn thất che bóng phải lớn hơn 0% và nhỏ hơn 100%.'],
  [/^Site latitude\/longitude are required \(GPS or Maps link\)\.$/, () => 'Cần vĩ độ và kinh độ công trình (GPS hoặc link Google Maps).'],
  [/^Site address is empty\.$/, () => 'Chưa có địa chỉ công trình.'],
  [/^Latitude must be between -90 and 90\.$/, () => 'Vĩ độ phải từ -90 đến 90.'],
  [/^Longitude must be between -180 and 180\.$/, () => 'Kinh độ phải từ -180 đến 180.'],
  [/^Roof length must be a finite number greater than 0 m\.$/, () => 'Chiều dài mái phải lớn hơn 0 m.'],
  [/^Roof width must be a finite number greater than 0 m\.$/, () => 'Chiều rộng mái phải lớn hơn 0 m.'],
  [/^A roof polygon needs at least 3 points\.$/, () => 'Mái đa giác cần ít nhất 3 điểm.'],
  [/^Polygon coordinates must be finite numbers\.$/, () => 'Tọa độ đa giác phải là số.'],
  [/^Roof polygon area must be greater than 0 m²\.$/, () => 'Diện tích mái đa giác phải lớn hơn 0 m².'],
  [/^Edge setback must be 0 m or more\.$/, () => 'Khoảng lùi mép phải từ 0 m trở lên.'],
  [/^Height must be 0 m or more\.$/, () => 'Chiều cao phải từ 0 m trở lên.'],
  [/^Module and row gaps must be 0 m or more\.$/, () => 'Khe giữa tấm và giữa hàng phải từ 0 m trở lên.'],
  [/^Confidence must be between 0 and 1\.$/, () => 'Độ tin cậy phải từ 0% đến 100%.'],
  [/^Obstacle\/corridor #(\d+) must have positive width and height\.$/, (m) => `Vật cản/lối đi số ${m[1]} phải có chiều rộng và chiều cao lớn hơn 0.`],
  [/^Obstacles and corridors cover the whole roof; no modules can be placed\.$/, () => 'Vật cản và lối đi phủ kín mái; không đặt được tấm nào.'],
  [/^No modules fit on this roof plane after setbacks and exclusions\.$/, () => 'Sau khi trừ khoảng lùi và vật cản, mái này không đặt được tấm nào.'],
  [/^Measurement source "(.+)" is not a confirmed physical measurement; capacity is preliminary until verified on site\.$/,
    (m) => `Cách đo "${m[1]}" chưa phải số đo thực tế; công suất chỉ là sơ bộ cho đến khi kiểm tra tại công trình.`],
  [/^(.+): no PV yield source \(PVGIS or sourced manual figure\)\.$/, (m) => `${m[1]}: chưa có sản lượng điện mặt trời (lấy từ dữ liệu nắng hoặc nhập tay có nguồn).`],
  [/^(.+): yield must be 12 non-negative monthly values\.$/, (m) => `${m[1]}: sản lượng phải có đủ 12 tháng, không âm.`],
  [/^At least one electricity bill is required\.$/, () => 'Cần ít nhất một hóa đơn điện.'],
  [/^Only (\d+) bill\(s\) provided; 12 are recommended\. Missing months are estimated\.$/, (m) => `Mới có ${m[1]} hóa đơn; nên có 12. Các tháng thiếu đang được ước tính.`],
  [/^(\d+) bill\(s\) excluded \(invalid or unconfirmed OCR\)\.$/, (m) => `${m[1]} hóa đơn bị loại (sai hoặc số OCR chưa xác nhận).`],
  [/^Bill period dates must be valid YYYY-MM-DD\.$/, () => 'Cần nhập đủ ngày bắt đầu và ngày kết thúc kỳ hóa đơn.'],
  [/^Bill period end is before its start\.$/, () => 'Ngày kết thúc kỳ hóa đơn đang trước ngày bắt đầu.'],
  [/^Bill kWh must be 0 or more\.$/, () => 'Số kWh trên hóa đơn phải từ 0 trở lên.'],
  [/^Bill amount must be 0 or more\.$/, () => 'Số tiền hóa đơn phải từ 0 trở lên.'],
  [/^OCR-extracted bill values need human confirmation before use\.$/, () => 'Số liệu đọc từ ảnh hóa đơn cần người kiểm tra và xác nhận trước khi dùng.'],
  [/^Total load is zero: PV would produce no bill savings \(no export revenue is counted\)\.$/, () => 'Tổng phụ tải bằng 0: điện mặt trời sẽ không giúp giảm hóa đơn (không tính tiền bán điện lên lưới).'],
  [/^No interval load data: self-consumption is a scenario based on an assumed daytime load share and is not verified\.$/, () => 'Chưa có phụ tải theo giờ: tỉ lệ dùng tại chỗ là giả định theo tỉ lệ dùng điện ban ngày, chưa được xác minh.'],
  [/^Interval data does not cover a full 8760-hour year; it is stored but not used for verified self-consumption\.$/, () => 'Số liệu theo giờ chưa đủ một năm (8760 giờ); đã lưu nhưng chưa dùng để xác minh tỉ lệ dùng tại chỗ.'],
  [/^Interval must be 5, 10, 15, 30 or 60 minutes\.$/, () => 'Bước thời gian phải là 5, 10, 15, 30 hoặc 60 phút.'],
  [/^Export limit must be 0 \(zero-export\) or more\.$/, () => 'Giới hạn phát lên lưới phải từ 0 (không phát) trở lên.'],
  [/^Export limit set but no interval data: the split between exported and curtailed energy is not known \(no export revenue is counted either way\)\.$/,
    () => 'Có giới hạn phát lên lưới nhưng chưa có số liệu theo giờ: chưa biết phần nào phát lên lưới, phần nào bị cắt (không tính tiền bán điện trong cả hai trường hợp).'],
  [/^No approved PV modules in the catalog\.$/, () => 'Danh mục chưa có tấm pin nào được duyệt.'],
  [/^No approved inverters in the catalog\.$/, () => 'Danh mục chưa có biến tần nào được duyệt.'],
  [/^At least one roof plane is required\.$/, () => 'Cần ít nhất một mái.'],
  [/^No technically valid design fits the roof with the available equipment\.$/, () => 'Với thiết bị hiện có, không thiết kế nào vừa mái và đạt kỹ thuật.'],
  [/^No valid design fits the stated budget\.$/, () => 'Không thiết kế hợp lệ nào vừa ngân sách khách nêu.'],
  [/^No mounting kit priced: CAPEX excludes mounting\.$/, () => 'Chưa có giá khung lắp: vốn đầu tư chưa gồm khung.'],
  [/^No balance-of-system item priced: CAPEX excludes cables\/protection\.$/, () => 'Chưa có giá vật tư phụ: vốn đầu tư chưa gồm cáp và thiết bị bảo vệ.'],
  [/^Cold-weather string Voc (.+) V exceeds the maximum DC voltage (.+) V\.$/, (m) => `Điện áp hở mạch chuỗi khi trời lạnh ${m[1]} V vượt điện áp DC tối đa ${m[2]} V.`],
  [/^Cold-weather string Voc (.+) V is above the MPPT window maximum (.+) V\.$/, (m) => `Điện áp hở mạch chuỗi khi trời lạnh ${m[1]} V cao hơn mức tối đa của dải MPPT ${m[2]} V.`],
  [/^Hot-weather string Vmp (.+) V is below the MPPT window minimum (.+) V\.$/, (m) => `Điện áp làm việc chuỗi khi trời nóng ${m[1]} V thấp hơn mức tối thiểu của dải MPPT ${m[2]} V.`],
  [/^MPPT input current (.+) A exceeds the inverter limit of (.+) A\.$/, (m) => `Dòng vào MPPT ${m[1]} A vượt giới hạn biến tần ${m[2]} A.`],
  [/^(\d+) strings per MPPT exceeds the inverter limit of (\d+)\.$/, (m) => `${m[1]} chuỗi trên mỗi MPPT vượt giới hạn biến tần ${m[2]}.`],
  [/^DC\/AC ratio (.+) exceeds the datasheet maximum (.+)\.$/, (m) => `Tỉ lệ DC/AC ${m[1]} vượt mức tối đa trong datasheet ${m[2]}.`],
  [/^Datasheet Vmp temperature coefficient not provided; Voc coefficient used as a proxy\.$/, () => 'Datasheet thiếu hệ số nhiệt của Vmp; tạm dùng hệ số của Voc.'],
  [/^DEMO pricebook: prices are synthetic and the quote is watermarked DEMO\.$/, () => 'Bảng giá DEMO: giá là giả lập và báo giá có đóng dấu DEMO.'],
  [/^DEMO tariff: figures are illustrative only and cannot be issued to a customer\.$/, () => 'Biểu giá điện DEMO: số liệu chỉ để minh họa, không được gửi cho khách thật.'],
  [/^No pricebook selected: quote blocked\.$/, () => 'Chưa chọn bảng giá: chưa phát hành được báo giá.'],
  [/^Pricebook expired on (.+): quote blocked\.$/, (m) => `Bảng giá hết hạn ngày ${m[1]}: chưa phát hành được báo giá.`],
  [/^Pricebook is valid only from (.+): quote blocked\.$/, (m) => `Bảng giá chỉ có hiệu lực từ ${m[1]}: chưa phát hành được báo giá.`],
  [/^Pricebook (.+) v(.+) is (\w+), not approved: quote blocked\.$/, (m) => `Bảng giá ${m[1]} v${m[2]} đang ở trạng thái ${m[3]}, chưa được duyệt: chưa phát hành được báo giá.`],
  [/^Pricebook has no approver or approval time: quote blocked\.$/, () => 'Bảng giá chưa có người duyệt hoặc thời điểm duyệt: chưa phát hành được báo giá.'],
  [/^SKU (.+) has no price in pricebook (.+) v(.+): quote blocked\.$/, (m) => `Mã ${m[1]} chưa có giá trong bảng giá ${m[2]} v${m[3]}: chưa phát hành được báo giá.`],
  [/^SKU (.+) sells below cost; CFO approval required\.$/, (m) => `Mã ${m[1]} đang bán dưới giá vốn; cần CFO duyệt.`],
  [/^Tariff (.+) v(.+) expired on (.+)\.$/, (m) => `Biểu giá điện ${m[1]} v${m[2]} hết hiệu lực ngày ${m[3]}.`],
  [/^Tariff (.+) v(.+) is effective only from (.+)\.$/, (m) => `Biểu giá điện ${m[1]} v${m[2]} chỉ có hiệu lực từ ${m[3]}.`],
  [/^Tariff has no reviewer; it cannot be used for a quote\.$/, () => 'Biểu giá điện chưa có người kiểm tra; chưa dùng được cho báo giá.'],
  [/^Discount cannot be negative\.$/, () => 'Giảm giá không được âm.'],

  // ── Quote issuing (service)
  [/^A discount needs a reason \(at least 5 characters\)\.$/, () => 'Cần ghi lý do giảm giá (ít nhất 5 ký tự).'],
  [/^Quote blocked: (.+)$/, (m) => `Chưa phát hành được báo giá: ${(m[1] ?? '').split('; ').map(tx).join('; ')}`],

  // ── CFO commercial policy
  [/^(economy|balanced|premium): discount (.+)% is above the (.+)% limit\.$/, (m) => `${tier(m[1])}: giảm ${m[2]}%, vượt giới hạn ${m[3]}%.`],
  [/^(economy|balanced|premium): margin (.+)% is below the (.+)% floor\.$/, (m) => `${tier(m[1])}: biên lợi nhuận ${m[2]}%, dưới mức sàn ${m[3]}%.`],
  [/^(economy|balanced|premium): margin cannot be computed\.$/, (m) => `${tier(m[1])}: chưa tính được biên lợi nhuận.`],
  [/^No CFO commercial policy is set \(BLOCKED_REAL_DATA\): every quote needs CFO approval\.$/, () => 'Chưa có chính sách thương mại của CFO: mọi báo giá đều cần CFO duyệt.'],
  [/^Discounts need CFO approval on this plan\.$/, () => 'Ở gói hiện tại, mọi mức giảm giá đều cần CFO duyệt.'],
  [/^Within CFO policy (.+) \(DEMO thresholds\)\.$/, (m) => `Trong chính sách CFO ${m[1]} (ngưỡng DEMO).`],
  [/^Within CFO policy (.+)\.$/, (m) => `Trong chính sách CFO ${m[1]}.`],

  // ── Team
  [/^Only an admin can invite people\.$/, () => 'Chỉ Quản trị mới mời được thành viên.'],
  [/^Enter a valid email address\.$/, () => 'Nhập email hợp lệ.'],
  [/^Choose a role\.$/, () => 'Chọn vai trò.'],
  [/^This person is already a member\.$/, () => 'Người này đã là thành viên.'],
  [/^Only an admin can change memberships\.$/, () => 'Chỉ Quản trị mới đổi được thành viên.'],
  [/^You cannot change your own membership\.$/, () => 'Không tự đổi vai trò hoặc khóa chính mình.'],
  [/^Member not found\.$/, () => 'Không tìm thấy thành viên.'],

  [/^Only the CFO or an admin can load tariffs\.$/, () => 'Chỉ CFO hoặc Quản trị mới nạp được biểu giá.'],
  [/^Only the CFO or an admin can set finance assumptions\.$/, () => 'Chỉ CFO hoặc Quản trị mới sửa được thông số tài chính.'],
  [/^A finance value is out of range\.$/, () => 'Có thông số tài chính nằm ngoài khoảng cho phép.'],
  [/^Only the CFO can confirm a tariff\.$/, () => 'Chỉ CFO mới xác nhận được biểu giá.'],
  [/^A DEMO tariff cannot be confirmed\.$/, () => 'Không xác nhận biểu giá DEMO.'],
  [/^Tariff not found\.$/, () => 'Không tìm thấy biểu giá.'],

  // ── Activity log lines and follow-up notes
  [/^Lead created$/, () => 'Tạo khách hàng'],
  [/^Imported from (.+)$/, (m) => `Nhập từ ${m[1]}`],
  [/^Quality issue raised: (.+)$/, (m) => `Đã ghi nhận vấn đề chất lượng: ${m[1]}`],
  [/^Customer satisfaction (\d)\/5(?:: (.+))?$/, (m) => `Mức hài lòng của khách ${m[1]}/5${m[2] ? `: ${m[2]}` : ''}`],
  [/^Survey updated$/, () => 'Cập nhật khảo sát'],
  [/^Status (\w+) → (\w+)(?:: (.+))?$/, (m) => `Trạng thái ${status(m[1])} → ${status(m[2])}${m[3] ? `: ${m[3]}` : ''}`],
  [/^Quote (\S+) issued \(SHA-256 (.+)\)$/, (m) => `Phát hành báo giá ${m[1]} (SHA-256 ${m[2]})`],
  [/^Follow-up done: (.*)$/, (m) => `Đã chăm sóc: ${m[1]}`],
  [/^Task “(.+)” assigned \(due (.+)\)$/, (m) => `Giao việc “${m[1]}” (hạn ${m[2]})`],
  [/^Auto: call back about quote (.+)$/, (m) => `Tự động: gọi lại khách về báo giá ${m[1]}`],

  // ── Notifications
  [/^CFO approval needed: (.+)$/, (m) => `Cần CFO duyệt: ${m[1]}`],
  [/^Quote (\S+) issued$/, (m) => `Đã phát hành báo giá ${m[1]}`],
  [/^(.+): version (\d+)(?:, Balanced option (.+) kWp, (.+) VND)?\. Awaiting commercial and technical approval\.$/,
    (m) => `${m[1]}: phiên bản ${m[2]}${m[3] ? `, phương án Cân bằng ${m[3]} kWp, ${m[4]} ₫` : ''}. Đang chờ duyệt thương mại và kỹ thuật.`],
  [/^Task assigned to you: “(.+)”$/, (m) => `Bạn được giao việc: “${m[1]}”`],
  [/^Due (.+), priority (\w+)\.$/, (m) => `Hạn ${m[1]}, ưu tiên ${({ high: 'cao', normal: 'thường', low: 'thấp' } as Record<string, string>)[m[2] ?? ''] ?? m[2]}.`],
  [/^Lead assigned: (.+)$/, (m) => `Được giao khách: ${m[1]}`],
  [/^Status (\w+)\.$/, (m) => `Trạng thái: ${status(m[1])}.`],
];

/** Translate one stored English sentence for display. Returns the text unchanged in English or when no rule fits. */
export function tx(text: string): string {
  if (getLocale() === 'en' || !text) return text;
  for (const [re, fmt] of RULES) {
    const m = text.match(re);
    if (m) return fmt(m);
  }
  // Several stored sentences joined by spaces (policy reasons in a notification body).
  const parts = text.split(/(?<=\.) (?=\S)/);
  if (parts.length > 1) {
    const out = parts.map(tx);
    if (out.some((x, k) => x !== parts[k])) return out.join(' ');
  }
  // "<roof label>: <engine message>" — keep the label, translate the message.
  const i = text.indexOf(': ');
  if (i > 0 && i < 60) {
    const rest = text.slice(i + 2);
    const translated = tx(rest);
    if (translated !== rest) return `${text.slice(0, i)}: ${translated}`;
  }
  return text;
}

/** Translate text made of several stored sentences joined by spaces (e.g. policy reasons, notification bodies). */
export function txAll(texts: readonly string[]): string {
  return texts.map(tx).join(' ');
}

export const tierLabel = (t: string): string => (getLocale() === 'en' ? t : tier(t));
export const stateLabel = (s: string): string => (getLocale() === 'en' ? s : state(s));
