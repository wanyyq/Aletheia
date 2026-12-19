// 运行时配置：默认与服务器同源，由 Node 服务器托管在 /admin/ 下。
// 如果确实需要把 admin-web 静态产物部署到其它站点，可将 apiBase 改为服务器地址
// （同时需要自行解决跨域 Cookie 与 CORS，默认部署方式不需要修改此文件）。
window.__ALETHEIA_ADMIN_CONFIG__ = {
  apiBase: "",
}
