import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
export default defineConfig({root:fileURLToPath(new URL('./',import.meta.url)),plugins:[react()],envDir:fileURLToPath(new URL('./',import.meta.url)),server:{host:'localhost',port:5173,strictPort:true,cors:false,fs:{strict:true,allow:[fileURLToPath(new URL('./',import.meta.url)),fileURLToPath(new URL('../node_modules/',import.meta.url))]},proxy:{'/api':{target:process.env.API_TARGET||'http://localhost:3001',changeOrigin:false}}},build:{outDir:'dist',emptyOutDir:true}});

