# Kling 4.0 Long Image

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
      summary: Kling 4.0 Long Image
      deprecated: false
      description: >-
        Generate one complete long image with Kling Image 4.0. Each task
        produces exactly one long image; the number of images cannot be set.


        - `skill=ecommerce`: product detail page. 1–3 product images in
        `image_urls` are required; `length` controls how long the page is.

        - `skill=webpage`: web page design. Only `style_image` and
        `subject_image` may be provided.


        Fields that belong to one skill must not be sent with the other skill —
        mixing them returns 422.


        ## Query Task Status

        After submitting the task, you can check the progress of the task and
        obtain the generated results through the unified query endpoint: 

        <Card title="Get Task Details" icon="lucide-search"
        href="/market/common/get-task-detail">
         Learn how to check the task status and obtain the generated results 
        </Card> 


        ::: tip[]

        In the production environment, it is recommended to use the
        "callBackUrl" parameter to receive the automatic notification upon
        completion of the generation, rather than polling the status endpoint. 

        :::


        Related resources

        <CardGroup cols={2}>
          <Card title="Market Overview" icon="lucide-store" href="/market/quickstart"> View all available models </Card>
          <Card title="General API" icon="lucide-cog" href="/common-api/get-account-credits"> View account credits and usage </Card>
        </CardGroup>
      operationId: kling-4-0-long-image
      tags:
        - docs/en/Market/Image    Models/Kling
      parameters: []
      requestBody:
        content:
          application/json:
            schema:
              type: object
              additionalProperties: false
              required:
                - model
                - input
              properties:
                model:
                  type: string
                  enum:
                    - kling-4-0/long-image
                  default: kling-4-0/long-image
                  description: >-
                    The model name used for generation. This endpoint must use
                    `kling-4-0/long-image`.
                callBackUrl:
                  type: string
                  format: uri
                  description: >-
                    Callback URL for task completion notifications. Optional
                    parameter. If provided, the system will send a POST request
                    to this URL when the task completes, whether it succeeds or
                    fails. If omitted, no callback notification will be sent.
                  example: https://your-domain.com/api/callback
                input:
                  type: object
                  additionalProperties: false
                  description: Input parameters for the generation task.
                  properties:
                    prompt:
                      type: string
                      description: >-
                        Required. Text prompt, max 20000 characters.

                        - `ecommerce`: reference product images as `@image_1`,
                        `@image_2` … in the order of `image_urls`.

                        - `webpage`: reference `style_image` as `@style` and
                        `subject_image` as `@subject`.


                        Any `@` immediately followed by a letter, digit,
                        underscore or Chinese character is treated as a
                        reference and there is no escaping, so emails and
                        @handles fail validation — use a full-width `＠` or put a
                        space after `@`. Referencing material that was not
                        provided returns 422.
                      maxLength: 20000
                      example: >-
                        A product detail page for @image_1, clean white
                        background, highlight the key features section by
                        section
                    image_urls:
                      type: array
                      items:
                        type: string
                        format: uri
                      description: >-
                        Product reference images, **required for `ecommerce`**
                        (1–3 publicly accessible URLs), referenced as `@image_1`
                        onward in order. Sending this with `webpage` returns
                        422. Do not use the field name `images`. Supported
                        formats: jpg, jpeg, png; max 20MB per image.


                        Recommended: width and height ≥ 300px, aspect ratio
                        between 2:5 and 5:2. This is not checked when the task
                        is created; images outside the range make the task fail
                        during generation.
                      maxItems: 3
                      example:
                        - https://example.com/product-1.png
                      minItems: 1
                    skill:
                      type: string
                      enum:
                        - ecommerce
                        - webpage
                      description: >-
                        Required. Generation mode (case-insensitive).

                        - `ecommerce`: product detail page; requires
                        `image_urls`, supports `length`.

                        - `webpage`: web page design; supports `style_image` and
                        `subject_image`.
                      example: ecommerce
                      default: ecommerce
                    style_image:
                      type: string
                      format: uri
                      description: >-
                        Style reference image, **`webpage` only**, optional.
                        Reference it in the prompt as `@style` to borrow its
                        visual style and layout. Supported formats: jpg, jpeg,
                        png; max 20MB per image. Sending this with `ecommerce`
                        returns 422.
                      example: https://example.com/style.png
                    subject_image:
                      type: string
                      format: uri
                      description: >-
                        Subject reference image, **`webpage` only**, optional.
                        Reference it in the prompt as `@subject`; the subject in
                        the image is preserved in the output. Supported formats:
                        jpg, jpeg, png; max 20MB per image. Sending this with
                        `ecommerce` returns 422.
                      example: https://example.com/subject.png
                    length:
                      type: string
                      enum:
                        - short
                        - medium
                        - long
                      description: >-
                        Page length, **`ecommerce` only**. Defaults to `medium`.

                        - `short`: about 2–5 sections

                        - `medium`: about 6–10 sections

                        - `long`: about 11–18 sections


                        A section is a content block within the single long
                        image, not a separate image. Sending this with `webpage`
                        returns 422.
                      example: medium
                      default: medium
                    resolution:
                      type: string
                      enum:
                        - 1k
                        - 2k
                      description: >-
                        Output resolution, available for both skills. Defaults
                        to `2k`. Pricing depends only on resolution, not on
                        `skill` or `length`.
                      example: 2k
                      default: 2k
                  required:
                    - skill
                    - prompt
            example:
              model: kling-4-0/long-image
              callBackUrl: https://your-domain.com/api/callback
              input:
                skill: ecommerce
                prompt: >-
                  A product detail page for @image_1, clean white background,
                  highlight the key features section by section
                image_urls:
                  - https://example.com/product-1.png
                length: medium
                resolution: 2k
      responses:
        '200':
          description: Request Successful
          content:
            application/json:
              schema:
                type: object
                required:
                  - data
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

                      - **422**: Validation Error - The request parameters
                      failed validation checks

                      - **429**: Rate Limited - Request limit has been exceeded
                      for this resource

                      - **433**: Request Limit - Sub-key Usage Exceeds Limit

                      - **455**: Service Unavailable - System is currently
                      undergoing maintenance

                      - **500**: Server Error - An unexpected error occurred
                      while processing the request

                      - **501**: Generation Failed - Content generation task
                      failed

                      - **505**: Feature Disabled - The requested feature is
                      currently disabled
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
                    description: Response message, error description when failed
                    example: success
                  data:
                    type: object
                    required:
                      - taskId
                    properties:
                      taskId:
                        type: string
                        description: >-
                          Task ID, can be used with Get Task Details endpoint to
                          query task status
                title: response not with recordId
          headers: {}
          x-apidog-name: 成功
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
      x-apidog-folder: docs/en/Market/Image    Models/Kling
      x-apidog-status: released
      x-run-in-apidog: https://app.apidog.com/web/project/1184766/apis/api-47185105-run
components:
  schemas: {}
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
