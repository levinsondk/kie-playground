# Kie - Image Upscale

## OpenAPI Specification

```yaml
openapi: 3.0.1
info:
  title: ''
  description: ''
  version: 1.0.0
paths:
  /api/v1/jobs/createTask:
    post:
      summary: Kie - Image Upscale
      deprecated: false
      description: >
        Upscale an image by `1x`, `2x`, `4x`, or `8x` while keeping the original
        aspect ratio. Detail is restored generatively, and text regions are
        upscaled with a fidelity pass so the text is never rewritten.


        `upscale_factor` multiplies both width and height. `1` enhances quality
        at the same size (denoise, sharpen, preserve text) without changing
        dimensions.


        ## Input limits


        - Publicly downloadable HTTP(S) image URL

        - File size ≤ 20 MB

        - Formats: JPG, PNG, WEBP, GIF (first frame only)


        ## Output limits


        - Output total pixels ≤ 67,108,864 (67 MP, about 8192×8192), and each
        side ≤ 16,384 px

        - The limit is checked at submission: if `input width × input height ×
        upscale_factor²` exceeds it, the request is rejected with **422** and no
        task is created or charged. Lower `upscale_factor` and retry


        | Input | upscale_factor | Output | Output MP |

        |---|---|---|---|

        | 1024×1024 | `1` | 1024×1024 | 1.05 |

        | 1024×1024 | `2` (default) | 2048×2048 | 4.19 |

        | 1024×1024 | `4` | 4096×4096 | 16.78 |

        | 1024×1024 | `8` | 8192×8192 | 67.11 |

        | 1646×1646 | `8` | — | 173 → 422 |


        ## Output


        - Output width and height = input width and height × `upscale_factor`
        (exact integers, nothing is cropped)

        - Format follows the input: JPG → JPG, WEBP → WEBP, everything else →
        PNG. Transparent backgrounds are filled with white

        - Result URL expires after about 14 days — download and store it if you
        need it longer


        ## Billing tiers


        Each task is billed once by the total output pixels:


        | Tier | Output total pixels |

        |---|---|

        | 2K | ≤ 4.19 MP |

        | 4K | ≤ 16.78 MP |

        | 8K | ≤ 67.11 MP |


        `1` (same-size enhancement) is tiered by the input size. For current
        prices, see [kie.ai/pricing](https://kie.ai/pricing).


        ## Create Task


        Submit with `model=kie/image-upscale` on the unified task endpoint.


        <Card title="Get Task Details" icon="lucide-search"
        href="/market/common/get-task-detail">
          After submission, use the unified query endpoint to check task progress and retrieve results
        </Card>


        ::: tip[]

        For production use, we recommend providing the `callBackUrl` parameter
        so your service can receive completion notifications instead of polling
        for task status. Callbacks may be delivered more than once — deduplicate
        by `taskId`.

        :::


        ## Related Resources


        <CardGroup cols={2}>
          <Card title="Market Overview" icon="lucide-store" href="/market/quickstart">
            Explore all available models
          </Card>
          <Card title="Common API" icon="lucide-cog" href="/common-api/get-account-credits">
            View account usage
          </Card>
        </CardGroup>
      operationId: kie-image-upscale
      tags:
        - docs/en/Market/Image    Models/Kie
      parameters: []
      requestBody:
        content:
          application/json:
            schema:
              type: object
              required:
                - model
                - input
              properties:
                model:
                  type: string
                  enum:
                    - kie/image-upscale
                  default: kie/image-upscale
                  description: |-
                    The model name to use for generation. Required field.

                    - Must be `kie/image-upscale` for this endpoint
                  examples:
                    - kie/image-upscale
                callBackUrl:
                  type: string
                  format: uri
                  description: >-
                    The URL to receive generation task completion updates.
                    Optional but recommended for production use.


                    - System will POST task status and results to this URL when
                    generation completes

                    - Callback includes generated content URLs and task
                    information

                    - Your callback endpoint should accept POST requests with
                    JSON payload containing results

                    - Alternatively, use the Get Task Details endpoint to poll
                    task status

                    - Callbacks may be delivered more than once — deduplicate by
                    `taskId`

                    - To ensure callback security, see [Webhook Verification
                    Guide](/common-api/webhook-verification) for signature
                    verification implementation
                  examples:
                    - https://your-domain.com/api/callback
                input:
                  type: object
                  description: Input parameters for the upscale task
                  properties:
                    image_url:
                      type: string
                      format: uri
                      description: >-
                        URL of the image to upscale. Required.


                        - Must be a publicly downloadable HTTP(S) URL

                        - Max file size: 20 MB

                        - Supported formats: JPG, PNG, WEBP, GIF (only the first
                        frame is used)

                        - Use a file URL after upload, not the file content
                        itself
                      examples:
                        - >-
                          https://static.aiquickdraw.com/tools/example/1794381136822_zlQCnA1z.jpg
                    upscale_factor:
                      type: string
                      enum:
                        - '1'
                        - '2'
                        - '4'
                        - '8'
                      default: '2'
                      description: >-
                        Upscale factor applied to both width and height, keeping
                        the aspect ratio. Optional. Allowed values: `"1"`,
                        `"2"`, `"4"`, `"8"` (numbers are also accepted).
                        Default: `"2"`.


                        - `1`: same-size quality enhancement (denoise, sharpen,
                        preserve text); dimensions do not change

                        - `2` / `4` / `8`: output width and height = input ×
                        factor

                        - Output must stay within 67 MP (about 8192×8192) and
                        16,384 px per side; otherwise the request is rejected
                        with 422 and not charged

                        - Billing tier (2K / 4K / 8K) is determined by the total
                        output pixels
                      examples:
                        - '2'
                      x-apidog-enum:
                        - value: '1'
                          name: ''
                          description: ''
                        - value: '2'
                          name: ''
                          description: ''
                        - value: '4'
                          name: ''
                          description: ''
                        - value: '8'
                          name: ''
                          description: ''
                  required:
                    - image_url
                  x-apidog-orders:
                    - image_url
                    - upscale_factor
                  x-apidog-ignore-properties: []
              x-apidog-orders:
                - model
                - callBackUrl
                - input
              x-apidog-ignore-properties: []
            example:
              model: kie/image-upscale
              callBackUrl: https://your-domain.com/api/callback
              input:
                image_url: >-
                  https://static.aiquickdraw.com/tools/example/1794381136822_zlQCnA1z.jpg
                upscale_factor: '2'
      responses:
        '200':
          description: Request successful
          content:
            application/json:
              schema:
                allOf:
                  - $ref: '#/components/schemas/response%20not%20with%20recordId'
          headers: {}
          x-apidog-name: ''
        '500':
          description: Server error.
          content:
            application/json:
              schema:
                type: object
                properties:
                  code:
                    type: integer
                    description: >-
                      Response status code


                      - **200**: Success - Request has been processed
                      successfully

                      - **401**: Unauthorized - Authentication credentials are
                      missing or invalid

                      - **402**: Insufficient Credits - Account does not have
                      enough credits to perform the operation

                      - **404**: Not Found - The requested resource or endpoint
                      does not exist

                      - **408**: Timeout - No result has been returned for over
                      10 minutes.

                      - **422**: Validation Error - The request parameters
                      failed validation checks

                      - **429**: Rate Limited - Request limit has been exceeded
                      for this resource

                      - **455**: Service Unavailable - System is currently
                      undergoing maintenance

                      - **500**: Server Error - An unexpected error occurred
                      while processing the request

                      - **501**: Generation Failed - Content generation task
                      failed

                      - **505**: Feature Disabled - The requested feature is
                      currently disabled
                  msg:
                    type: string
                    description: Response message, error description when failed
                  data:
                    type: object
                    properties: {}
                    x-apidog-orders: []
                    x-apidog-ignore-properties: []
                x-apidog-orders:
                  - code
                  - msg
                  - data
                required:
                  - code
                  - msg
                  - data
                x-apidog-ignore-properties: []
              example:
                code: 500
                msg: >-
                  Server Error - An unexpected error occurred while processing
                  the request
                data: null
          headers: {}
          x-apidog-name: Error
      security:
        - BearerAuth: []
          x-apidog:
            schemeGroups:
              - id: kn8M4YUlc5i0A0179ezwx
                schemeIds:
                  - BearerAuth
            required: true
            use:
              id: kn8M4YUlc5i0A0179ezwx
            scopes:
              kn8M4YUlc5i0A0179ezwx:
                BearerAuth: []
      callbacks:
        imageTaskCompleted:
          '{request.body#/callBackUrl}':
            post:
              description: >-
                The system sends this callback when the `kie/image-upscale` task
                succeeds or fails.
              requestBody:
                required: true
                content:
                  application/json:
                    schema:
                      type: object
                      required:
                        - code
                        - msg
                        - data
                      properties:
                        code:
                          type: integer
                          description: >-
                            Unified callback code: 200 for success, 501 for
                            failure.
                          enum:
                            - 200
                            - 501
                        msg:
                          type: string
                          description: Unified callback message.
                          enum:
                            - Playground task completed successfully.
                            - Playground task failed.
                        data:
                          type: object
                          required:
                            - taskId
                            - model
                            - state
                            - param
                          properties:
                            taskId:
                              type: string
                              description: The unique task identifier.
                            model:
                              type: string
                              description: The model used for the task.
                              enum:
                                - kie/image-upscale
                            state:
                              type: string
                              description: Terminal task state.
                              enum:
                                - success
                                - fail
                            param:
                              type: string
                              description: >-
                                JSON string containing the submitted task
                                parameters.
                            resultJson:
                              type: string
                              nullable: true
                              description: >-
                                JSON string containing resultUrls when
                                successful. Present only when state is success.
                                Result URLs expire after about 14 days.
                            failCode:
                              type: string
                              nullable: true
                              description: >-
                                Failure code, a numeric string such as "400" or
                                "500". Present only when state is fail.
                            failMsg:
                              type: string
                              nullable: true
                              description: Failure reason. Present only when state is fail.
                            costTime:
                              type: integer
                              format: int64
                              description: >-
                                Processing time in seconds. Present on both
                                success and failure callbacks.
                            completeTime:
                              type: integer
                              format: int64
                              description: Task completion timestamp.
                            createTime:
                              type: integer
                              format: int64
                              description: Task creation timestamp.
                            updateTime:
                              type: integer
                              format: int64
                              description: >-
                                Use completeTime as the completion time;
                                updateTime may equal createTime.
                    examples:
                      success:
                        summary: Task completed successfully
                        value:
                          code: 200
                          msg: Playground task completed successfully.
                          data:
                            taskId: task_example_image_webhook_001
                            model: kie/image-upscale
                            state: success
                            param: >-
                              {"input": "{\"image_url\":
                              \"https://example.com/input-image.png\",
                              \"upscale_factor\": \"2\"}", "callBackUrl":
                              "https://example.com/callback", "model":
                              "kie/image-upscale"}
                            resultJson: >-
                              {"resultUrls":
                              ["https://example.com/upscaled-image.png"]}
                            costTime: 15
                            completeTime: 1234567890
                            createTime: 1234560000
                            updateTime: 1234567890
                      failure:
                        summary: Task failed
                        value:
                          code: 501
                          msg: Playground task failed.
                          data:
                            taskId: task_example_image_webhook_001
                            model: kie/image-upscale
                            state: fail
                            param: >-
                              {"input": "{\"image_url\":
                              \"https://example.com/input-image.png\",
                              \"upscale_factor\": \"2\"}", "callBackUrl":
                              "https://example.com/callback", "model":
                              "kie/image-upscale"}
                            failCode: '400'
                            failMsg: <error detail>
                            costTime: 3
              responses:
                '200':
                  description: Callback received successfully.
                  content:
                    application/json:
                      schema:
                        type: object
                        properties:
                          code:
                            type: integer
                            example: 200
                          msg:
                            type: string
                            example: success
                      example:
                        code: 200
                        msg: success
      x-apidog-folder: docs/en/Market/Image    Models/Kie
      x-apidog-status: released
      x-run-in-apidog: https://app.apidog.com/web/project/1184766/apis/api-46846102-run
components:
  schemas:
    response not with recordId:
      type: object
      required:
        - data
      properties:
        code:
          type: integer
          description: >-
            Status code of the request. The HTTP status is 200 even when the
            request fails, so always check this field: 200 means success; any
            other value means the request failed and msg describes the reason.
            Common values: 401 invalid or missing API key; 402 insufficient
            credits; 429 rate limit exceeded; 422 or 500 the request could not
            be processed (read msg and check your parameters before retrying).
          enum:
            - 200
            - 401
            - 402
            - 404
            - 422
            - 429
            - 433
            - 455
            - 500
            - 501
            - 505
        msg:
          type: string
          description: Response message, error description upon failure
          examples:
            - success
        data:
          type: object
          required:
            - taskId
          properties:
            taskId:
              type: string
              description: >-
                The task ID can be used with the "Get Task Details" endpoint to
                query the task status.
              examples:
                - dc1928bfcbc77cb6c85f3359a9c718b3
          x-apidog-orders:
            - taskId
          x-apidog-ignore-properties: []
      x-apidog-orders:
        - code
        - msg
        - data
      x-apidog-ignore-properties: []
      x-apidog-folder: ''
  securitySchemes:
    BearerAuth:
      type: bearer
      scheme: bearer
      bearerFormat: API Key
      description: >-
        All API requests require a Bearer Token. Add the header `Authorization:
        Bearer YOUR_API_KEY` to authenticate requests.
    BearerAuth1:
      type: bearer
      scheme: bearer
      bearerFormat: API Key
      description: >-
        所有 API 请求都需要 Bearer Token。请在请求头中添加 `Authorization: Bearer YOUR_API_KEY`
        进行身份验证。
servers:
  - url: https://api.kie.ai
    description: 正式环境
security:
  - BearerAuth: []
    x-apidog:
      schemeGroups:
        - id: kn8M4YUlc5i0A0179ezwx
          schemeIds:
            - BearerAuth
      required: true
      use:
        id: kn8M4YUlc5i0A0179ezwx
      scopes:
        kn8M4YUlc5i0A0179ezwx:
          BearerAuth: []

```
