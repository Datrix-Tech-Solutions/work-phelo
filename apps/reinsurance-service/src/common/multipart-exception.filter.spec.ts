import {
  Controller,
  INestApplication,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { FileInterceptor } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { MultipartExceptionFilter } from './multipart-exception.filter';

@Controller()
class UploadFixtureController {
  @Post('upload')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 1024 } }))
  upload(@UploadedFile() file: Express.Multer.File) {
    return { size: file.size };
  }

  @Post('failure')
  failure() {
    throw new Error('Internal detail');
  }
}

describe('Multipart exception HTTP contracts', () => {
  let app: INestApplication;
  let baseUrl: string;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [UploadFixtureController],
    }).compile();
    app = module.createNestApplication({ logger: false });
    app.useGlobalFilters(
      new MultipartExceptionFilter(app.get(HttpAdapterHost).httpAdapter),
    );
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  });

  afterAll(async () => {
    await app?.close();
  });

  function upload(field: string, size: number, count = 1) {
    const body = new FormData();
    for (let i = 0; i < count; i++) {
      body.append(field, new Blob([new Uint8Array(size)]), 'fixture.pdf');
    }
    return fetch(`${baseUrl}/upload`, { method: 'POST', body });
  }

  it('preserves successful upload and rejects invalid fields and excess files', async () => {
    for (const [field, count] of [
      ['unexpected', 1],
      ['file', 2],
    ] as const) {
      const response = await upload(field, 8, count);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        statusCode: 400,
        message: 'Unexpected field',
      });
    }
    const response = await upload('file', 8);
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ size: 8 });
  });

  it('preserves the 413 size limit and 400 malformed multipart response', async () => {
    const oversize = await upload('file', 1025);
    expect(oversize.status).toBe(413);
    await oversize.json();

    const malformed = await fetch(`${baseUrl}/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'multipart/form-data' },
      body: 'invalid multipart fixture',
    });
    expect(malformed.status).toBe(400);
    await malformed.json();
  });

  it('preserves the default sanitized 500 response for internal errors', async () => {
    const response = await fetch(`${baseUrl}/failure`, { method: 'POST' });
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      statusCode: 500,
      message: 'Internal server error',
    });
  });
});
