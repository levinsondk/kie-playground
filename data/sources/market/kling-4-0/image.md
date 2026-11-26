# Kling 4.0 Image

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
      summary: Kling 4.0 Image
      deprecated: false
      description: >-
        Generate images with Kling Image 4.0. One endpoint covers both
        text-to-image and image-to-image: omit `image_urls` for pure
        text-to-image, or provide reference images and mention them in `prompt`
        as `@image_1`, `@image_2` …. Use `mode=series` to generate a coherent
        set of images.


        The output format depends on resolution: `2k` / `4k` usually return PNG,
        `8k` returns JPEG.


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
      operationId: kling-4-0-image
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
                    - kling-4-0/image
                  default: kling-4-0/image
                  description: >-
                    The model name used for generation. This endpoint must use
                    `kling-4-0/image`.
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
                        Text prompt describing the image to generate (required,
                        max 20000 characters).

                        - When reference images are provided, mention them as
                        `@image_1`, `@image_2` … in the same order as
                        `image_urls`; mention elements as `@name`. Mentioning an
                        image that was not provided returns a parameter error
                        and the task is not created.

                        - To render text in the image, put the text inside
                        quotation marks.
                      maxLength: 20000
                      example: >-
                        A red apple on a white table, studio lighting,
                        photorealistic
                    image_urls:
                      type: array
                      items:
                        type: string
                        format: uri
                      description: >-
                        Reference images (optional, up to 10).

                        - Omit for pure text-to-image; provide images for
                        image-to-image and mention them in `prompt` as
                        `@image_1`, `@image_2` … in array order.

                        - Must be publicly accessible http/https URLs. Supported
                        formats: jpg, jpeg, png; max 20MB each.
                      maxItems: 10
                      example:
                        - https://example.com/reference-1.png
                      default: []
                    elements:
                      type: array
                      maxItems: 10
                      default: []
                      description: >-
                        Subjects created for this task only (optional). Mention
                        them in `prompt` as `@name`.

                        - `image_urls` and `elements` together cannot exceed 10
                        items.

                        - Mentions use longest match: if both `Hero` and `Hero2`
                        are declared, `@Hero2` matches `Hero2`. An English name
                        followed directly by a letter, digit or underscore is
                        not a match; a Chinese name may be followed directly by
                        Chinese text.

                        - Mentioning an undeclared element returns a parameter
                        error and the task is not created.
                      items:
                        type: object
                        required:
                          - name
                          - image_urls
                        properties:
                          name:
                            type: string
                            minLength: 1
                            maxLength: 20
                            example: Hero
                            description: >-
                              Name used in the prompt as `@Hero`. 1–20
                              characters; Chinese, letters, digits and
                              underscore only. Must be unique
                              (case-insensitive). Reserved names
                              (case-insensitive, N is a number) cannot be used:
                              `image_N`, `object_N`.
                          image_urls:
                            type: array
                            minItems: 2
                            maxItems: 4
                            items:
                              type: string
                              format: uri
                            example:
                              - https://example.com/hero-front.jpg
                              - https://example.com/hero-side.jpg
                            description: >-
                              2–4 publicly accessible images of the same subject
                              from different angles. The first image is the
                              primary view (front face / main angle). Supported
                              formats: jpg, jpeg, png; max 20MB each.
                          tag:
                            type: string
                            enum:
                              - character
                              - animal
                              - prop
                              - costume
                              - scene
                              - effect
                              - others
                            example: character
                            description: >-
                              Subject category. Optional; inferred automatically
                              when omitted.
                          description:
                            type: string
                            maxLength: 100
                            example: A young man in a red jacket
                            description: Optional subject description, max 100 characters.
                    mode:
                      type: string
                      enum:
                        - default
                        - series
                      description: >-
                        Generation mode.

                        - `default`: standard generation; `count` can be 1–9.

                        - `series`: generates a coherent set of images (e.g. the
                        same character from morning to night); `count` is
                        required and can be 2–10.
                      example: default
                      default: default
                    resolution:
                      type: string
                      enum:
                        - 2k
                        - 4k
                        - 8k
                      description: >-
                        Output resolution. `2k` / `4k` usually return PNG, `8k`
                        returns JPEG — do not hard-code the file extension.
                      example: 2k
                      default: 2k
                    aspect_ratio:
                      type: string
                      enum:
                        - auto
                        - '9:16'
                        - '2:3'
                        - '3:4'
                        - '1:1'
                        - '4:3'
                        - '3:2'
                        - '16:9'
                        - '21:9'
                      description: >-
                        Aspect ratio of the output image. `auto` lets the model
                        choose based on the prompt and reference images.
                      example: auto
                      default: auto
                    count:
                      type: integer
                      description: |-
                        Number of images to generate (integer).
                        - `mode=default`: 1–9, defaults to 1.
                        - `mode=series`: **required**, 2–10.
                        The result contains one URL per generated image.
                      minimum: 1
                      maximum: 10
                      multipleOf: 1
                      example: 1
                      default: 1
                  required:
                    - prompt
            example:
              model: kling-4-0/image
              callBackUrl: https://your-domain.com/api/callback
              input:
                prompt: A red apple on a white table, studio lighting, photorealistic
                image_urls:
                  - https://example.com/reference-1.png
                mode: default
                resolution: 2k
                aspect_ratio: auto
                count: 1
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
      x-run-in-apidog: https://app.apidog.com/web/project/1184766/apis/api-47180235-run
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
