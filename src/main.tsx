import React from "react";
import ReactDOM from "react-dom/client";
import { App as AntdApp, ConfigProvider } from "antd";
import zhCN from "antd/locale/zh_CN";
import App from "./App";
import 'antd/dist/reset.css';

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <ConfigProvider locale={zhCN} theme={{ token: {
      colorPrimary: "#375bd2",
      colorText: "#172440",
      colorTextSecondary: "#657494",
      borderRadius: 9,
      fontFamily: 'Inter, "Segoe UI", "Microsoft YaHei UI", "PingFang SC", sans-serif',
    } }}>
      <AntdApp><App /></AntdApp>
    </ConfigProvider>
  </React.StrictMode>,
);
