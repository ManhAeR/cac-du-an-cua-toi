// Nguồn tải và khóa công khai kiểm tra chữ ký bản cập nhật (khóa bí mật: xem cong-cu/tao-khoa.ps1).
// Tách riêng để bộ kiểm thử dựng exe với khóa thử và máy chủ tải giả; exe thật không có cách nào đổi nguồn hay khóa lúc chạy.
static class KhoaCapNhat
{
    public const string GOC = "https://github.com/ManhAeR/cac-du-an-cua-toi/releases/download/";
    public const string KHOA = "<RSAKeyValue><Modulus>qqz7Ahj7H9EyTKy2Zq6iqrSafIfajsQTW/LYFgDMXhn/8wQeGd7TMas8O9xabpKPVkRZz1tUJ6pvtpjRAUMyl47X5LCQ/G7jaB+pT9EtvGWlWJa0W90Dn7A+0+w5DeuLP3dHqME6ObIM8yDkfMoC/ciYQZQVzjHu9XnxrrCMv2epHvgmAOUeuMMHbNqE8UJgUcoTLlF4nXPnPr5a3VB9oNGiVx/c7UL7wnA352OZn87NnbMvEnu8PeAa0MMPcmH9IIYenyawMYoorUcVBzswhAnSQcSG3plKRw7hSfhgGKaQ+5nq8DFHO4ZBQGCxLVV9kzg3ExjaJs9jFoiTO/wNeTMrKUQMYr1uBr7xKHyXT8GzSdOcwhS52nH0iFKcZiSdbTV+U6ovTTGbzXvCGfhnVAUikgnJjJ2XEDtmjnLTm7THzmTmAwlkbx2V0Ium8yo/+Ks8U/Zb2i7YztlrKclvFSwavSP9Nnt64pkJr2AsUmgpPQqXNydh3p8rh8rUAGB5</Modulus><Exponent>AQAB</Exponent></RSAKeyValue>";
    // Tính bằng giây: chờ sau khi khởi động, giữa hai lần kiểm tra, chờ máy trạm hiện hộp chờ, chờ việc đang làm dở, chờ bản mới chạy được
    public const int CHO_DAU = 60, CHU_KY = 6 * 3600, CHO_TRAM = 15, CHO_XONG = 60, CHO_KHOE = 60;
    public static readonly bool THU = false;   // true: tự kiểm tra cả khi chạy không giao diện (bộ kiểm thử)
}
